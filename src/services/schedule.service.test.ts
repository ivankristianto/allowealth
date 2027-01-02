import { beforeEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import * as schema from '@/db/schema/sqlite';
import { resetCacheManager } from '@/lib/cache';
import type { UpsertScheduleInput } from '@/lib/contracts/schedule';
import { AccountService } from './account.service';
import { ExchangeRateService } from './exchange-rate.service';
import { FireSettingsService } from './fire-settings.service';
import { ScheduleService } from './schedule.service';
import { runWithTokenActor, type TokenActor } from '@/lib/token-actor';
import { ServiceError, TokenLimitError } from './service-errors';
import { createFinanceFixture, type FinanceFixture } from './test-helpers/finance-fixtures';

// December 2026, with transactions recorded from January to November
const NOW = new Date('2026-12-19T03:00:00Z');

const GOV_BOND: UpsertScheduleInput = {
  instrument_group: 'government_bond',
  principal: '500000000',
  coupon_rate_pct: '6.6',
  frequency: 'semiannual',
  first_payment_date: '2025-04-17',
  purchase_date: '2025-01-10',
  maturity_date: '2030-10-17',
};

describe('ScheduleService', () => {
  let fixture: FinanceFixture;
  let service: ScheduleService;
  let ws: string;
  let user: string;
  let bank: string;
  let bond: string;
  let interest: string;

  beforeEach(() => {
    resetCacheManager();
    fixture = createFinanceFixture();
    service = new ScheduleService(fixture.memory.db);
    ws = fixture.workspaceId;
    user = fixture.userId;
    bank = fixture.addAccount({ name: 'Everyday', type: 'bank_account', balance: '10000000' });
    bond = fixture.addAccount({ name: 'Gov Bond A', type: 'bond', balance: '500000000' });
    interest = fixture.addCategory({
      name: 'Interest',
      type: 'income',
      income_source_type: 'passive',
    });
    // Records from January to November close those months
    fixture.addTransaction({ type: 'expense', amount: '1', date: '2026-01-02', accountId: bank });
    fixture.addTransaction({ type: 'expense', amount: '1', date: '2026-11-28', accountId: bank });
  });

  describe('price paid', () => {
    async function everyFigure() {
      const years = await Promise.all(
        [2026, 2027].map((year) => service.getYear(ws, { year }, NOW))
      );
      const range = await service.getMonthRange(ws, { from: '2026-12', months: 12 }, NOW);
      const open = await service.listOpenPayments(ws, {}, NOW);
      const next = await service.listNextHoldingPayments(ws, NOW);
      return {
        years: years.map((year) => ({
          ...year,
          holdings: year.holdings.map(
            ({ purchase_price: _price, income_on_price_pct: _income, ...rest }) => rest
          ),
        })),
        range,
        open,
        next,
      };
    }

    test('no payout, month or year total changes with the price or the value now', async () => {
      await service.upsert(ws, user, bond, GOV_BOND);
      const before = await everyFigure();
      expect(before.years[1]!.totals.total).not.toBe('0');

      await service.upsert(ws, user, bond, { ...GOV_BOND, purchase_price: '450000000' });
      expect(await everyFigure()).toEqual(before);

      await new AccountService(fixture.memory.db as never).updateBalance(bond, ws, {
        balance: '430000000',
      });
      expect(await everyFigure()).toEqual(before);
    });

    test('the income on it covers the next twelve months, whatever year is shown', async () => {
      await service.upsert(ws, user, bond, { ...GOV_BOND, purchase_price: '450000000' });
      await service.setOverride(ws, user, bond, '2027-04', { amount: '12000000' });
      for (const year of [2026, 2027]) {
        const [holding] = (await service.getYear(ws, { year }, NOW)).holdings;
        expect(holding!.income_on_price_pct).toBe('6.33');
      }
    });

    test('Accounts reads the same record at once', async () => {
      await service.upsert(ws, user, bond, GOV_BOND);
      expect((await service.bondTerms(ws)).get(bond)).toMatchObject({
        principal: '500000000',
        purchase_price: null,
      });
      await service.upsert(ws, user, bond, {
        ...GOV_BOND,
        principal: '400000000',
        purchase_price: '360000000',
      });
      expect((await service.bondTerms(ws)).get(bond)).toMatchObject({
        principal: '400000000',
        purchase_price: '360000000',
      });
    });

    test('money that moved after the details were saved is noticed, earlier money is not', async () => {
      await service.upsert(ws, user, bond, { ...GOV_BOND, purchase_price: '450000000' });
      const saved = new Date('2026-06-01T00:00:00Z');
      fixture.memory.db.update(schema.accountSchedules).set({ updated_at: saved }).run();
      const moved = async () => (await service.bondTerms(ws)).get(bond)!.money_moved_since;
      const transfer = (date: string, createdAt: string) => {
        const id = fixture.addTransaction({
          type: 'transfer',
          amount: '50000000',
          date,
          accountId: bond,
          toAccountId: bank,
        });
        fixture.memory.db
          .update(schema.transactions)
          .set({ created_at: new Date(createdAt) })
          .where(eq(schema.transactions.id, id))
          .run();
        return id;
      };

      transfer('2026-05-10', '2026-05-10T00:00:00Z');
      transfer('2025-01-10', '2026-07-01T00:00:00Z');
      expect(await moved()).toBe(false);

      const sale = transfer('2026-07-02', '2026-07-02T00:00:00Z');
      expect(await moved()).toBe(true);
      expect((await service.getYear(ws, {}, NOW)).holdings[0]!.money_moved_since).toBe(true);
      fixture.memory.db
        .update(schema.transactions)
        .set({ deleted_at: new Date() })
        .where(eq(schema.transactions.id, sale))
        .run();
      expect(await moved()).toBe(false);
    });
  });

  const receipt = (date: string, amount: string, accountId = bank, currency?: 'IDR' | 'USD') =>
    fixture.addTransaction({
      type: 'income',
      amount,
      date,
      accountId,
      categoryId: interest,
      currency,
    });
  const cellsOf = async (year: number, ownerId?: string) => {
    const result = await service.getYear(ws, { year, ownerId }, NOW);
    return Object.fromEntries(
      result.holdings.map((holding) => [
        holding.name,
        Object.fromEntries(
          holding.cells
            .filter((cell) => cell.amount !== null)
            .map((cell) => [cell.month.slice(5), `${cell.basis}:${cell.amount}`])
        ),
      ])
    );
  };

  test('the year defaults to the workspace year and marks closed months', async () => {
    const result = await service.getYear(ws, {}, NOW);
    expect(result.year).toBe(2026);
    expect(result.current_month).toBe('2026-12');
    expect(result.months.map((month) => month.closed)).toEqual([...Array(11).fill(true), false]);
    expect(result.holdings).toEqual([]);
    expect(result.totals.total).toBe('0');
  });

  test('a closed month shows the linked receipt and an unlinked one counts zero', async () => {
    await service.upsert(ws, user, bond, GOV_BOND);
    const april = receipt('2026-04-17', '16500000');
    receipt('2026-10-17', '16500000');
    await service.linkReceipt(ws, user, { transaction_id: april, account_id: bond });

    expect(await cellsOf(2026)).toEqual({
      'Gov Bond A': { '04': 'received:16500000', '10': 'missed:0' },
    });
    const result = await service.getYear(ws, { year: 2026 }, NOW);
    expect(result.missed_count).toBe(1);
    expect(result.totals.months[3]).toBe('16500000');
    expect(result.totals.total).toBe('16500000');
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0]).toMatchObject({
      instrument_group: 'government_bond',
      count: 1,
      total: '16500000',
    });
  });

  test('linked receipts plus unlinked passive income equals all passive income', async () => {
    await service.upsert(ws, user, bond, GOV_BOND);
    const april = receipt('2026-04-17', '16500000');
    receipt('2026-04-20', '250000');
    await service.linkReceipt(ws, user, { transaction_id: april, account_id: bond });

    const { realized, totals } = await service.getYear(ws, { year: 2026 }, NOW);
    expect(realized.passive.map((row) => [row.name, row.total])).toEqual([['Interest', '250000']]);
    expect(realized.passive_income_totals.months[3]).toBe('16750000');
    expect(Number(totals.months[3]) + Number(realized.passive_totals.months[3])).toBe(16750000);
  });

  test('capital gain categories sit apart from passive income', async () => {
    const sales = fixture.addCategory({
      name: 'Fund sales',
      type: 'income',
      income_source_type: 'passive',
    });
    fixture.addTransaction({
      type: 'income',
      amount: '4000000',
      date: '2026-03-05',
      accountId: bank,
      categoryId: sales,
    });
    await service.updateSettings(ws, { capital_gain_category_ids: [sales] });

    const { realized } = await service.getYear(ws, { year: 2026 }, NOW);
    expect(realized.gains.map((row) => [row.name, row.total])).toEqual([['Fund sales', '4000000']]);
    expect(realized.passive).toEqual([]);
    expect(realized.passive_income_totals.total).toBe('0');
  });

  test('an open month shows the override, and clearing it returns the computed amount', async () => {
    await service.upsert(ws, user, bond, GOV_BOND);
    await service.setOverride(ws, user, bond, '2027-04', { amount: '17000000' });
    expect(await cellsOf(2027)).toEqual({
      'Gov Bond A': { '04': 'override:17000000', '10': 'scheduled:16500000' },
    });
    expect((await service.getYear(ws, { year: 2027 }, NOW)).totals.total).toBe('33500000');

    expect(await service.clearOverride(ws, bond, '2027-04')).toBe(true);
    expect(await service.clearOverride(ws, bond, '2027-04')).toBe(false);
    expect((await cellsOf(2027))['Gov Bond A']!['04']).toBe('scheduled:16500000');
  });

  test('a holding is listed only in the years it was held', async () => {
    await service.upsert(ws, user, bond, GOV_BOND);
    expect((await service.getYear(ws, { year: 2024 }, NOW)).holdings).toEqual([]);
    expect((await service.getYear(ws, { year: 2031 }, NOW)).groups).toEqual([]);
    expect((await service.getYear(ws, { year: 2030 }, NOW)).holdings).toHaveLength(1);
  });

  test('a rate step recomputes the payments after it', async () => {
    await service.upsert(ws, user, bond, GOV_BOND);
    // Effective on the April coupon date, so the whole period to October pays 7%
    await service.addRateStep(ws, bond, { effective_from: '2027-04-17', rate_pct: '7' });
    expect(await cellsOf(2027)).toEqual({
      'Gov Bond A': { '04': 'scheduled:16500000', '10': 'scheduled:17500000' },
    });
  });

  test('USD holdings convert received months at their own rate and open months at the latest month-end rate', async () => {
    const usdBank = fixture.addAccount({
      name: 'USD savings',
      type: 'bank_account',
      balance: '0',
      currency: 'USD',
    });
    const usdBond = fixture.addAccount({
      name: 'USD Bond',
      type: 'bond',
      balance: '40000',
      currency: 'USD',
    });
    await service.upsert(ws, user, usdBond, {
      ...GOV_BOND,
      principal: '40000',
      coupon_rate_pct: '4.8',
      first_payment_date: '2025-01-19',
      purchase_date: '2024-11-01',
      maturity_date: '2050-01-19',
    });
    await new ExchangeRateService(fixture.memory.db).upsertMany(ws, user, [
      { base_currency: 'USD', quote_currency: 'IDR', month: '2026-01', rate: '16250' },
      { base_currency: 'USD', quote_currency: 'IDR', month: '2026-11', rate: '16600' },
    ]);
    const january = receipt('2026-01-12', '960.00', usdBank, 'USD');
    await service.linkReceipt(ws, user, { transaction_id: january, account_id: usdBond });

    const year2026 = await service.getYear(ws, { year: 2026 }, NOW);
    expect(year2026.holdings[0]!.cells[0]).toMatchObject({
      basis: 'received',
      amount: '960.00',
      converted: '15600000',
      fx_rate: '16250',
    });
    const latest = { currency: 'USD', rate: '16600', month: '2026-11', source: 'latest_month_end' };
    expect(year2026.future_fx).toEqual(latest);

    const year2027 = await service.getYear(ws, { year: 2027 }, NOW);
    expect(year2027.future_fx).toEqual(latest);
    expect(year2027.holdings[0]!.cells[6]).toMatchObject({
      basis: 'scheduled',
      amount: '960.00',
      converted: '15936000',
    });
    expect(year2027.totals.total).toBe('31872000');
    expect(year2027.holdings[0]!.total).toBe('1920.00');
  });

  test('with no stored rate, open months use the workspace default rate and say so', async () => {
    const usdBond = fixture.addAccount({
      name: 'USD Bond',
      type: 'bond',
      balance: '40000',
      currency: 'USD',
    });
    await service.upsert(ws, user, usdBond, { ...GOV_BOND, principal: '40000' });
    await new FireSettingsService(fixture.memory.db).update(ws, { default_fx_rate: '16000' });

    const result = await service.getYear(ws, { year: 2027 }, NOW);
    expect(result.future_fx).toEqual({
      currency: 'USD',
      rate: '16000',
      month: null,
      source: 'workspace_default',
    });
    expect(result.holdings[0]!.cells[3]).toMatchObject({
      amount: '1320.00',
      converted: '21120000',
    });
    expect(result.missing_fx).toEqual([]);
  });

  test('a scheduled payment carries its estimated date, from the terms or the last receipt', async () => {
    // Pays 28 Jun and 28 Dec; today is 19 Dec 2026
    await service.upsert(ws, user, bond, { ...GOV_BOND, first_payment_date: '2025-06-28' });
    const typed = fixture.addAccount({ name: 'Typed Note', type: 'bond', balance: '1' });
    await service.upsert(ws, user, typed, {
      instrument_group: 'corporate_bond',
      principal: '100000000',
      frequency: 'manual',
      purchase_date: '2025-01-10',
    });
    await service.setOverride(ws, user, typed, '2026-12', { amount: '2000000' });
    await service.setOverride(ws, user, typed, '2027-02', { amount: '2000000' });
    const october = receipt('2026-10-31', '2000000');
    await service.linkReceipt(ws, user, { transaction_id: october, account_id: typed });

    const year = await service.getYear(ws, { year: 2026 }, NOW);
    const [byTerms, byReceipt] = ['Gov Bond A', 'Typed Note'].map((name) =>
      year.holdings.find((holding) => holding.name === name)!
    );
    expect(byTerms!.cells[11]).toMatchObject({
      basis: 'scheduled',
      estimated_date: '2026-12-28',
      estimated_date_source: 'terms',
    });
    expect(byTerms!.payment_day).toEqual({ day: 28, source: 'terms' });
    expect(byReceipt!.cells[11]).toMatchObject({
      basis: 'override',
      estimated_date: '2026-12-31',
      estimated_date_source: 'last_receipt',
    });
    expect(byReceipt!.payment_day).toEqual({ day: 31, source: 'last_receipt' });
    expect(byReceipt!.last_receipt_date).toBe('2026-10-31');
    expect(byReceipt!.cells[9]).toMatchObject({ basis: 'received', estimated_date: null });
    expect(year.summary.next_payment_date).toBe('2026-12-28');

    const next = await service.getYear(ws, { year: 2027 }, NOW);
    const typed2027 = next.holdings.find((holding) => holding.name === 'Typed Note')!;
    expect(typed2027.cells[1]!.estimated_date).toBe('2027-02-28');
    expect(next.summary.next_payment_date).toBeNull();
  });

  test('a hand-typed holding takes its day from past receipts, here a placeholder 10th', async () => {
    const typed = fixture.addAccount({ name: 'Typed Deposit', type: 'bank_account', balance: '1' });
    await service.upsert(ws, user, typed, {
      instrument_group: 'time_deposit',
      principal: '100000000',
      frequency: 'manual',
      purchase_date: '2026-06-02',
    });
    for (const date of ['2026-09-10', '2026-10-10', '2026-11-10']) {
      await service.linkReceipt(ws, user, {
        transaction_id: receipt(date, '400000'),
        account_id: typed,
      });
    }
    await service.setOverride(ws, user, typed, '2026-12', { amount: '400000' });

    const { holdings } = await service.getYear(ws, { year: 2026 }, NOW);
    expect(holdings[0]!.payment_day).toEqual({ day: 10, source: 'last_receipt' });
    expect(holdings[0]!.last_receipt_date).toBe('2026-11-10');
    expect(holdings[0]!.cells[11]).toMatchObject({
      basis: 'override',
      amount: '400000',
      estimated_date: '2026-12-10',
      estimated_date_source: 'last_receipt',
    });
  });

  test('a current-month payment whose date has passed is not the next payment', async () => {
    await service.upsert(ws, user, bond, { ...GOV_BOND, first_payment_date: '2025-06-05' });
    const { summary, holdings } = await service.getYear(ws, { year: 2026 }, NOW);
    expect(holdings[0]!.cells[11]!.estimated_date).toBe('2026-12-05');
    expect(summary.next_payment_date).toBeNull();
  });

  test('the summary splits the year into received and still expected', async () => {
    await service.upsert(ws, user, bond, { ...GOV_BOND, first_payment_date: '2025-06-15' });
    const june = receipt('2026-06-15', '16400000');
    await service.linkReceipt(ws, user, { transaction_id: june, account_id: bond });

    const { summary, totals } = await service.getYear(ws, { year: 2026 }, NOW);
    expect(summary).toEqual({
      expected: '32900000',
      received: '16400000',
      remaining: '16500000',
      before_records: '0',
      monthly_average: '2741667',
      current_month: '16500000',
      next_payment_date: null,
    });
    expect(totals.total).toBe(summary.expected);
    expect((await service.getYear(ws, { year: 2027 }, NOW)).summary.current_month).toBeNull();
  });

  test('the current month reads as received once every payment in it has arrived', async () => {
    const second = fixture.addAccount({ name: 'Gov Bond B', type: 'bond', balance: '500000000' });
    const december = { ...GOV_BOND, first_payment_date: '2025-06-15' };
    await service.upsert(ws, user, bond, december);
    await service.upsert(ws, user, second, december);
    const monthOf = async (index: number) =>
      (await service.getYear(ws, { year: 2026 }, NOW)).months[index];
    expect((await monthOf(11))!.receipts).toBe('none');

    const first = receipt('2026-12-14', '16500000');
    await service.linkReceipt(ws, user, { transaction_id: first, account_id: bond });
    const partly = await service.getYear(ws, { year: 2026 }, NOW);
    expect(partly.months[11]!.receipts).toBe('some');
    expect(partly.holdings[0]!.cells[11]).toMatchObject({
      basis: 'received',
      received_date: '2026-12-14',
      estimated_date: null,
    });
    expect(partly.holdings[1]!.cells[11]).toMatchObject({
      basis: 'scheduled',
      received_date: null,
      estimated_date: '2026-12-15',
    });

    const other = receipt('2026-12-16', '16500000');
    await service.linkReceipt(ws, user, { transaction_id: other, account_id: second });
    expect((await monthOf(11))!.receipts).toBe('all');
    expect((await monthOf(10))!.receipts).toBe('none');
  });

  test('a USD holding with no rate at all is reported and left out of the totals', async () => {
    const usdBond = fixture.addAccount({
      name: 'USD Bond',
      type: 'bond',
      balance: '40000',
      currency: 'USD',
    });
    await service.upsert(ws, user, usdBond, { ...GOV_BOND, principal: '40000' });
    const result = await service.getYear(ws, { year: 2027 }, NOW);
    expect(result.missing_fx).toEqual(['USD']);
    expect(result.totals.total).toBe('0');
    expect(result.holdings[0]!.cells[3]).toMatchObject({ amount: '1320.00', converted: null });
  });

  test('the owner filter keeps only that owner and each owner has a total row', async () => {
    const spouse = 'ws-finance-spouse';
    fixture.memory.db
      .insert(schema.users)
      .values({
        id: spouse,
        workspace_id: ws,
        name: 'Spouse',
        role: 'member',
        email: 'spouse@example.test',
      })
      .run();
    const spouseBond = nanoid();
    fixture.memory.db
      .insert(schema.accounts)
      .values({
        id: spouseBond,
        workspace_id: ws,
        created_by_user_id: spouse,
        name: 'Corp Bond B',
        type: 'bond',
        account_class: 'non_liquid',
        balance: '100000000',
        currency: 'IDR',
      })
      .run();
    await service.upsert(ws, user, bond, GOV_BOND);
    await service.upsert(ws, user, spouseBond, {
      instrument_group: 'corporate_bond',
      principal: '100000000',
      coupon_rate_pct: '8',
      frequency: 'quarterly',
      first_payment_date: '2026-03-10',
      purchase_date: '2025-12-10',
      maturity_date: '2028-12-10',
    });

    const everyone = await service.getYear(ws, { year: 2027 }, NOW);
    expect(
      Object.fromEntries(everyone.owner_totals.map((row) => [row.owner_id, row.total]))
    ).toEqual({ [user]: '33000000', [spouse]: '8000000' });
    expect(everyone.totals.total).toBe('41000000');

    const mine = await service.getYear(ws, { year: 2027, ownerId: spouse }, NOW);
    expect(mine.holdings.map((holding) => holding.name)).toEqual(['Corp Bond B']);
    expect(mine.totals.total).toBe('8000000');
  });

  describe('receipt links', () => {
    beforeEach(async () => {
      await service.upsert(ws, user, bond, GOV_BOND);
    });

    const rejects = async (transactionId: string, accountId = bond) => {
      try {
        await service.linkReceipt(ws, user, {
          transaction_id: transactionId,
          account_id: accountId,
        });
      } catch (error) {
        return error instanceof ServiceError ? error.statusCode : error;
      }
      return 'linked';
    };

    test('refuses a transaction outside a passive category', async () => {
      const salary = fixture.addCategory({ name: 'Salary', type: 'income' });
      const pay = fixture.addTransaction({
        type: 'income',
        amount: '1',
        date: '2026-04-01',
        accountId: bank,
        categoryId: salary,
      });
      const spend = fixture.addTransaction({
        type: 'expense',
        amount: '1',
        date: '2026-04-01',
        accountId: bank,
      });
      expect(await rejects(pay)).toBe(400);
      expect(await rejects(spend)).toBe(400);
    });

    test('refuses another currency, a second link, a deleted transaction and an account with no schedule', async () => {
      const usd = receipt('2026-04-17', '10', bank, 'USD');
      expect(await rejects(usd)).toBe(400);

      const coupon = receipt('2026-04-17', '16500000');
      expect(await rejects(coupon)).toBe('linked');
      expect(await rejects(coupon)).toBe(409);

      const deleted = fixture.addTransaction({
        type: 'income',
        amount: '5',
        date: '2026-04-17',
        accountId: bank,
        categoryId: interest,
        deleted: true,
      });
      expect(await rejects(deleted)).toBe(404);
      expect(await rejects(receipt('2026-05-01', '5'), bank)).toBe(404);
    });

    test('candidates are free passive receipts of the month and the one after, plus this holding’s own', async () => {
      const coupon = receipt('2026-04-17', '16500000');
      const late = receipt('2026-05-03', '120000');
      receipt('2026-06-02', '99');
      receipt('2026-04-16', '10', bank, 'USD');
      await service.linkReceipt(ws, user, { transaction_id: coupon, account_id: bond });

      const candidates = await service.listReceiptCandidates(ws, bond, '2026-04');
      expect(candidates.map((row) => [row.transaction_id, row.linked])).toEqual([
        [coupon, true],
        [late, false],
      ]);

      expect(await service.unlinkReceipt(ws, coupon)).toBe(true);
      expect(await service.unlinkReceipt(ws, coupon)).toBe(false);
    });

    test('money outside the accounts the holding pays into, or another owner’s, waits behind show more', async () => {
      const spouse = 'ws-finance-spouse';
      fixture.memory.db
        .insert(schema.users)
        .values({
          id: spouse,
          workspace_id: ws,
          name: 'Spouse',
          role: 'member',
          email: 'spouse@example.test',
        })
        .run();
      const brokerage = fixture.addAccount({ name: 'Broker', type: 'stock', balance: '0' });
      const spouseBank = fixture.addAccount({ name: 'Joint', type: 'bank_account', balance: '0' });
      fixture.memory.db
        .update(schema.accounts)
        .set({ created_by_user_id: spouse })
        .where(eq(schema.accounts.id, spouseBank))
        .run();
      const elsewhere = (rows: Array<{ transaction_id: string; elsewhere: boolean }>) =>
        Object.fromEntries(rows.map((row) => [row.transaction_id, row.elsewhere]));

      // No link yet: any account of the owner is where this holding might pay
      const coupon = receipt('2026-04-17', '16500000');
      const dividend = receipt('2026-04-20', '300000', brokerage);
      const theirs = receipt('2026-04-21', '16500000', spouseBank);
      expect(elsewhere(await service.listReceiptCandidates(ws, bond, '2026-04'))).toEqual({
        [coupon]: false,
        [dividend]: false,
        [theirs]: true,
      });

      // After a link, only the account it landed in (and the holding itself) comes first
      const october = receipt('2026-10-17', '16500000');
      const octoberDividend = receipt('2026-10-20', '300000', brokerage);
      const intoBond = receipt('2026-10-22', '5', bond);
      await service.linkReceipt(ws, user, { transaction_id: coupon, account_id: bond });
      expect(elsewhere(await service.listReceiptCandidates(ws, bond, '2026-10'))).toEqual({
        [october]: false,
        [octoberDividend]: true,
        [intoBond]: false,
      });
      await service.linkReceipt(ws, user, { transaction_id: octoberDividend, account_id: bond });
      const afterLink = await service.listReceiptCandidates(ws, bond, '2026-10');
      expect(afterLink.find((row) => row.linked)?.transaction_id).toBe(octoberDividend);
    });

    test('a holding that pays into another owner’s account offers that account first after one link', async () => {
      const spouse = 'ws-finance-spouse';
      fixture.memory.db
        .insert(schema.users)
        .values({
          id: spouse,
          workspace_id: ws,
          name: 'Spouse',
          role: 'member',
          email: 's@example.test',
        })
        .run();
      const joint = fixture.addAccount({ name: 'Joint', type: 'bank_account', balance: '0' });
      fixture.memory.db
        .update(schema.accounts)
        .set({ created_by_user_id: spouse })
        .where(eq(schema.accounts.id, joint))
        .run();

      const april = receipt('2026-04-17', '16500000', joint);
      expect((await service.listReceiptCandidates(ws, bond, '2026-04'))[0]?.elsewhere).toBe(true);
      await service.linkReceipt(ws, user, { transaction_id: april, account_id: bond });

      const october = receipt('2026-10-17', '16500000', joint);
      const ownBank = receipt('2026-10-20', '250000');
      const listed = await service.listReceiptCandidates(ws, bond, '2026-10');
      expect(Object.fromEntries(listed.map((row) => [row.transaction_id, row.elsewhere]))).toEqual({
        [october]: false,
        [ownBank]: true,
      });
    });

    test('a stored payout account comes first, ahead of what earlier links taught', async () => {
      const savings = fixture.addAccount({ name: 'Savings', type: 'bank_account', balance: '0' });
      const april = receipt('2026-04-17', '16500000');
      await service.linkReceipt(ws, user, { transaction_id: april, account_id: bond });
      await service.upsert(ws, user, bond, { ...GOV_BOND, payout_account_id: savings });

      const intoSavings = receipt('2026-10-17', '16500000', savings);
      const intoBank = receipt('2026-10-18', '250000');
      const listed = await service.listReceiptCandidates(ws, bond, '2026-10');
      expect(Object.fromEntries(listed.map((row) => [row.transaction_id, row.elsewhere]))).toEqual({
        [intoSavings]: false,
        [intoBank]: true,
      });
    });

    test('the payout account is kept when left out, cleared by null, and shown with a suggestion', async () => {
      const april = receipt('2026-04-17', '16500000');
      await service.linkReceipt(ws, user, { transaction_id: april, account_id: bond });
      const holdingOf = async () =>
        (await service.getYear(ws, { year: 2026 }, NOW)).holdings.find(
          (h) => h.account_id === bond
        )!;
      expect(await holdingOf()).toMatchObject({
        payout_account_id: null,
        payout_account_name: null,
        payout_suggestion: { id: bank, name: 'Everyday' },
      });

      await service.upsert(ws, user, bond, { ...GOV_BOND, payout_account_id: bank });
      await service.upsert(ws, user, bond, GOV_BOND);
      expect(await holdingOf()).toMatchObject({
        payout_account_id: bank,
        payout_account_name: 'Everyday',
      });
      await service.upsert(ws, user, bond, { ...GOV_BOND, payout_account_id: null });
      expect((await holdingOf()).payout_account_id).toBeNull();
    });

    test('a payout account must be an open asset account in the holding currency', async () => {
      const usd = fixture.addAccount({
        name: 'USD',
        type: 'bank_account',
        balance: '0',
        currency: 'USD',
      });
      const card = fixture.addAccount({ name: 'Card', type: 'credit_card', balance: '0' });
      const closed = fixture.addAccount({
        name: 'Old',
        type: 'bank_account',
        balance: '0',
        status: 'closed',
      });
      const status = async (payout: string) => {
        try {
          await service.upsert(ws, user, bond, { ...GOV_BOND, payout_account_id: payout });
          return 'saved';
        } catch (error) {
          return error instanceof ServiceError ? error.statusCode : error;
        }
      };
      expect(await status(usd)).toBe(400);
      expect(await status(card)).toBe(400);
      expect(await status(closed)).toBe(400);
      expect(await status('no-such-account')).toBe(400);
      expect(await status(bank)).toBe('saved');
      // Once stored, closing that account does not block editing the other terms
      fixture.memory.db
        .update(schema.accounts)
        .set({ status: 'closed' })
        .where(eq(schema.accounts.id, bank))
        .run();
      expect(await status(bank)).toBe('saved');
    });

    test('a link that no longer counts does not widen the first list', async () => {
      const brokerage = fixture.addAccount({ name: 'Broker', type: 'stock', balance: '0' });
      const salary = fixture.addCategory({ name: 'Salary', type: 'income' });
      const coupon = receipt('2026-04-17', '16500000');
      const mistake = receipt('2026-05-20', '300000', brokerage);
      await service.linkReceipt(ws, user, { transaction_id: coupon, account_id: bond });
      await service.linkReceipt(ws, user, { transaction_id: mistake, account_id: bond });
      // The mistaken receipt is recategorised, so its link now carries an issue
      fixture.memory.db
        .update(schema.transactions)
        .set({ category_id: salary })
        .where(eq(schema.transactions.id, mistake))
        .run();

      const dividend = receipt('2026-10-20', '300000', brokerage);
      const listed = await service.listReceiptCandidates(ws, bond, '2026-10');
      expect(listed.find((row) => row.transaction_id === dividend)?.elsewhere).toBe(true);
    });
  });

  describe('a linked receipt is checked on every read', () => {
    let coupon: string;
    const edit = (values: Partial<typeof schema.transactions.$inferInsert>) =>
      fixture.memory.db
        .update(schema.transactions)
        .set(values)
        .where(eq(schema.transactions.id, coupon))
        .run();
    const april = async () => {
      const result = await service.getYear(ws, { year: 2026 }, NOW);
      return { result, cell: result.holdings[0]!.cells[3]! };
    };
    const linkRows = () => fixture.memory.db.select().from(schema.scheduleReceipts).all();

    beforeEach(async () => {
      await service.upsert(ws, user, bond, GOV_BOND);
      coupon = receipt('2026-04-17', '3000000');
      await service.linkReceipt(ws, user, { transaction_id: coupon, account_id: bond });
    });

    test('it counts while it is passive income in the holding currency', async () => {
      const { result, cell } = await april();
      expect(cell).toMatchObject({ basis: 'received', amount: '3000000', unmatched_receipts: 0 });
      expect(result.summary.received).toBe('3000000');
      expect(result.realized.passive_income_totals.months[3]).toBe('3000000');
    });

    test('recategorised to salary it stops counting, and the link is kept and flagged', async () => {
      const salary = fixture.addCategory({ name: 'Salary', type: 'income' });
      edit({ category_id: salary });

      const { result, cell } = await april();
      expect(cell).toMatchObject({ basis: 'missed', amount: '0', unmatched_receipts: 1 });
      expect(result.summary.received).toBe('0');
      expect(result.totals.months[3]).toBe('0');
      expect(result.realized.passive_income_totals.months[3]).toBe('0');
      expect(linkRows()).toHaveLength(1);

      const [listed] = await service.listReceiptCandidates(ws, bond, '2026-04');
      expect(listed).toMatchObject({ transaction_id: coupon, linked: true, issue: 'not_passive' });
    });

    test('turned into an expense it stops counting', async () => {
      edit({ type: 'expense' });
      const { result, cell } = await april();
      expect(cell).toMatchObject({ basis: 'missed', unmatched_receipts: 1 });
      expect(result.summary.received).toBe('0');
      const [listed] = await service.listReceiptCandidates(ws, bond, '2026-04');
      expect(listed).toMatchObject({ linked: true, issue: 'not_income' });
    });

    test('changed to another currency it is not added to the holding at par', async () => {
      edit({ currency: 'USD', amount: '200' });
      const { result, cell } = await april();
      expect(cell).toMatchObject({ basis: 'missed', amount: '0', unmatched_receipts: 1 });
      expect(result.totals.total).toBe('0');
      const [listed] = await service.listReceiptCandidates(ws, bond, '2026-04');
      expect(listed).toMatchObject({ linked: true, issue: 'currency' });
    });

    test('a holding whose only trace in a year is a broken link still shows, so it can be fixed', async () => {
      await service.upsert(ws, user, bond, { ...GOV_BOND, purchase_date: '2027-01-10' });
      edit({ type: 'expense' });
      const { result } = await april();
      expect(result.holdings).toHaveLength(1);
      expect(result.holdings[0]!.cells[3]!.unmatched_receipts).toBe(1);
    });

    test('when its category becomes a capital gain it counts under gains only, once', async () => {
      await service.updateSettings(ws, { capital_gain_category_ids: [interest] });
      const { result, cell } = await april();
      expect(cell).toMatchObject({ basis: 'missed', unmatched_receipts: 1 });
      expect(result.summary.received).toBe('0');
      expect(result.totals.total).toBe('0');
      expect(result.realized.gains_totals.months[3]).toBe('3000000');
      expect(result.realized.passive_totals.total).toBe('0');
      expect(result.realized.passive_income_totals.total).toBe('0');
      const [listed] = await service.listReceiptCandidates(ws, bond, '2026-04');
      expect(listed).toMatchObject({ linked: true, issue: 'capital_gain' });
    });

    test('a broken link does not set the payment day', async () => {
      await service.upsert(ws, user, bond, {
        instrument_group: 'corporate_bond',
        principal: '1000',
        frequency: 'manual',
        purchase_date: '2025-01-10',
      });
      expect((await april()).result.holdings[0]!.payment_day).toEqual({
        day: 17,
        source: 'last_receipt',
      });
      edit({ type: 'expense' });
      expect((await april()).result.holdings[0]!.payment_day).toBeNull();
    });
  });

  describe('capital gains stay out of receipts', () => {
    test('a sale cannot be linked and is not offered, and it counts under gains only', async () => {
      await service.upsert(ws, user, bond, GOV_BOND);
      const gains = fixture.addCategory({
        name: 'Take profit',
        type: 'income',
        income_source_type: 'passive',
      });
      await service.updateSettings(ws, { capital_gain_category_ids: [gains] });
      const sale = fixture.addTransaction({
        type: 'income',
        amount: '4000000',
        date: '2026-04-20',
        accountId: bank,
        categoryId: gains,
      });

      expect(await service.listReceiptCandidates(ws, bond, '2026-04')).toEqual([]);
      const error = await service
        .linkReceipt(ws, user, { transaction_id: sale, account_id: bond })
        .then(
          () => null,
          (caught: unknown) => caught
        );
      expect(error).toBeInstanceOf(ServiceError);
      expect((error as ServiceError).statusCode).toBe(400);
      expect((error as ServiceError).message).toContain('capital gain');

      const result = await service.getYear(ws, { year: 2026 }, NOW);
      expect(result.summary.received).toBe('0');
      expect(result.realized.gains_totals.total).toBe('4000000');
      expect(result.realized.passive_income_totals.total).toBe('0');
    });
  });

  describe('a payment that arrives late', () => {
    beforeEach(async () => {
      await service.upsert(ws, user, bond, GOV_BOND);
    });

    test('linked from the month it was due, it clears that month and shows when it arrived', async () => {
      const late = receipt('2026-05-02', '16500000');
      expect(
        await service.linkReceipt(ws, user, {
          transaction_id: late,
          account_id: bond,
          month: '2026-04',
        })
      ).toEqual({ transaction_id: late, account_id: bond, month: '2026-04' });

      expect(await cellsOf(2026)).toEqual({
        'Gov Bond A': { '04': 'received:16500000', '10': 'missed:0' },
      });
      const result = await service.getYear(ws, { year: 2026 }, NOW);
      expect(result.missed_count).toBe(1);
      expect(result.realized.passive_income_totals.months[3]).toBe('16500000');
      expect(result.realized.passive_income_totals.months[4]).toBe('0');

      expect(await service.listReceiptCandidates(ws, bond, '2026-04')).toMatchObject([
        { transaction_id: late, date: '2026-05-02', linked: true, late: true, issue: null },
      ]);
      expect(await service.listReceiptCandidates(ws, bond, '2026-05')).toEqual([]);
    });

    test('a December payment that lands in January counts in the year it was due', async () => {
      await service.upsert(ws, user, bond, { ...GOV_BOND, first_payment_date: '2025-06-15' });
      fixture.addTransaction({ type: 'expense', amount: '1', date: '2025-01-02', accountId: bank });
      const late = receipt('2026-01-03', '16500000');
      await service.linkReceipt(ws, user, {
        transaction_id: late,
        account_id: bond,
        month: '2025-12',
      });
      expect((await cellsOf(2025))['Gov Bond A']).toMatchObject({ '12': 'received:16500000' });
      expect((await cellsOf(2026))['Gov Bond A']!['01']).toBeUndefined();

      // The passive income figure of each year agrees with its grid
      const year2025 = await service.getYear(ws, { year: 2025 }, NOW);
      expect(year2025.realized.passive_income_totals.months[11]).toBe('16500000');
      expect(year2025.realized.passive_income_totals.total).toBe(year2025.summary.received);
      const year2026 = await service.getYear(ws, { year: 2026 }, NOW);
      expect(year2026.realized.passive_income_totals.months[0]).toBe('0');
      expect(year2026.realized.passive_income_totals.total).toBe('0');
    });

    test('a monthly holding does not offer next month’s own payment as a late one', async () => {
      await service.upsert(ws, user, bond, {
        ...GOV_BOND,
        frequency: 'monthly',
        first_payment_date: '2025-02-17',
        maturity_date: '2030-10-17',
      });
      const april = receipt('2026-04-17', '2750000');
      const may = receipt('2026-05-17', '2750000');
      const ids = async (month: string) =>
        (await service.listReceiptCandidates(ws, bond, month)).map((row) => row.transaction_id);

      // May's payment belongs to May until May has its own receipt
      expect(await ids('2026-04')).toEqual([april]);
      await service.linkReceipt(ws, user, { transaction_id: may, account_id: bond });
      expect(await ids('2026-04')).toEqual([april]);

      // A second May transaction can then be April's money arriving late
      const extra = receipt('2026-05-20', '2750000');
      expect(await ids('2026-04')).toEqual([april, extra]);
      await service.linkReceipt(ws, user, {
        transaction_id: extra,
        account_id: bond,
        month: '2026-04',
      });
      expect((await cellsOf(2026))['Gov Bond A']).toMatchObject({
        '04': 'received:2750000',
        '05': 'received:2750000',
      });
    });

    test('a hand edit of zero next month means no payment is expected there', async () => {
      await service.upsert(ws, user, bond, {
        ...GOV_BOND,
        frequency: 'monthly',
        first_payment_date: '2025-02-17',
        maturity_date: '2030-10-17',
      });
      const may = receipt('2026-05-17', '2750000');
      await service.setOverride(ws, user, bond, '2026-05', { amount: '0' });
      expect(
        (await service.listReceiptCandidates(ws, bond, '2026-04')).map((row) => row.transaction_id)
      ).toEqual([may]);
    });

    test('a transaction dated outside the month and the next cannot be linked to it', async () => {
      const far = receipt('2026-06-02', '16500000');
      const error = await service
        .linkReceipt(ws, user, { transaction_id: far, account_id: bond, month: '2026-04' })
        .then(
          () => null,
          (caught: unknown) => caught
        );
      expect((error as ServiceError).statusCode).toBe(400);
      const early = receipt('2026-03-30', '16500000');
      await expect(
        service.linkReceipt(ws, user, { transaction_id: early, account_id: bond, month: '2026-04' })
      ).rejects.toBeInstanceOf(ServiceError);
    });
  });

  test('an estimated date is only for a payment still to come', async () => {
    // Monthly on the 17th. Records run January to November 2026 and today is 19 December 2026.
    await service.upsert(ws, user, bond, {
      ...GOV_BOND,
      frequency: 'monthly',
      first_payment_date: '2025-02-17',
      maturity_date: '2030-10-17',
    });
    const cells = async (year: number) =>
      (await service.getYear(ws, { year }, NOW)).holdings[0]!.cells.map(
        (cell) => cell.estimated_date
      );
    // 2025 is before the records: the schedule shows, with no estimate
    expect((await cells(2025)).every((date) => date === null)).toBe(true);
    expect(await cells(2026)).toEqual([...Array(11).fill(null), '2026-12-17']);
    expect((await cells(2027))[0]).toBe('2027-01-17');
  });

  test('months from before the first record show the schedule but are not still expected', async () => {
    const later = createFinanceFixture();
    const laterService = new ScheduleService(later.memory.db);
    const cash = later.addAccount({ name: 'Everyday', type: 'bank_account', balance: '1' });
    const held = later.addAccount({ name: 'Gov Bond A', type: 'bond', balance: '500000000' });
    // Records start in July
    later.addTransaction({ type: 'expense', amount: '1', date: '2026-07-03', accountId: cash });
    later.addTransaction({ type: 'expense', amount: '1', date: '2026-11-28', accountId: cash });
    await laterService.upsert(later.workspaceId, later.userId, held, {
      ...GOV_BOND,
      first_payment_date: '2025-06-15',
    });

    const result = await laterService.getYear(later.workspaceId, { year: 2026 }, NOW);
    expect(result.months.map((month) => month.before_records)).toEqual([
      ...Array(6).fill(true),
      ...Array(6).fill(false),
    ]);
    expect(result.months.map((month) => month.closed)).toEqual([
      ...Array(6).fill(false),
      ...Array(5).fill(true),
      false,
    ]);
    // June is shown as scheduled, December is the only payment still awaited
    expect(result.holdings[0]!.cells[5]).toMatchObject({ basis: 'scheduled', amount: '16500000' });
    expect(result.summary).toMatchObject({
      expected: '33000000',
      received: '0',
      remaining: '16500000',
      before_records: '16500000',
    });
    expect(result.missed_count).toBe(0);
  });

  test('other passive income rows add up to their totals after conversion', async () => {
    const usdBank = fixture.addAccount({
      name: 'USD savings',
      type: 'bank_account',
      balance: '0',
      currency: 'USD',
    });
    const months = ['2026-01', '2026-02', '2026-03'];
    await new ExchangeRateService(fixture.memory.db).upsertMany(
      ws,
      user,
      months.map((month) => ({
        base_currency: 'USD',
        quote_currency: 'IDR',
        month,
        rate: '16250.5',
      }))
    );
    // 0.33 × 16250.5 is 5362.665: 5363 a month, 16089 for the three, not 16088
    for (const month of months) receipt(`${month}-05`, '0.33', usdBank, 'USD');

    const { realized } = await service.getYear(ws, { year: 2026 }, NOW);
    const sum = (values: string[]) => values.reduce((total, value) => total + Number(value), 0);
    for (const row of realized.passive) expect(sum(row.months)).toBe(Number(row.total));
    expect(sum(realized.passive.map((row) => row.total))).toBe(
      Number(realized.passive_totals.total)
    );
    expect(realized.passive[0]).toMatchObject({ name: 'Interest', total: '16089' });
    expect(realized.passive_totals.total).toBe('16089');
    expect(realized.passive_income_totals.total).toBe('16089');
  });

  test('a coupon booked by one member for another member’s bond counts for the bond’s owner', async () => {
    const spouse = 'ws-finance-spouse';
    fixture.memory.db
      .insert(schema.users)
      .values({
        id: spouse,
        workspace_id: ws,
        name: 'Spouse',
        role: 'member',
        email: 'spouse@example.test',
      })
      .run();
    await service.upsert(ws, user, bond, GOV_BOND);
    const coupon = receipt('2026-04-17', '16500000');
    fixture.memory.db
      .update(schema.transactions)
      .set({ created_by_user_id: spouse })
      .where(eq(schema.transactions.id, coupon))
      .run();
    await service.linkReceipt(ws, user, { transaction_id: coupon, account_id: bond });

    const owner = await service.getYear(ws, { year: 2026, ownerId: user }, NOW);
    expect(owner.totals.months[3]).toBe('16500000');
    expect(owner.realized.passive_income_totals.months[3]).toBe('16500000');
    const booker = await service.getYear(ws, { year: 2026, ownerId: spouse }, NOW);
    expect(booker.holdings).toEqual([]);
    expect(booker.realized.passive_income_totals.months[3]).toBe('0');
  });

  describe('app password limits on receipt links', () => {
    const actor = (limits: TokenActor['limits']): TokenActor => ({
      kind: 'app_password',
      tokenId: 'pat_schedule',
      tokenName: 'Agent',
      userId: user,
      workspaceId: ws,
      limits,
    });
    const refused = (run: () => Promise<unknown>) =>
      run().then(
        () => null,
        (caught: unknown) => caught
      );

    test('an own-transactions token cannot link or unlink a transaction it did not create', async () => {
      await service.upsert(ws, user, bond, GOV_BOND);
      const coupon = receipt('2026-04-17', '16500000');
      const limited = actor({ own_transactions_only: true });
      expect(
        await runWithTokenActor(limited, () =>
          refused(() => service.linkReceipt(ws, user, { transaction_id: coupon, account_id: bond }))
        )
      ).toBeInstanceOf(TokenLimitError);

      await service.linkReceipt(ws, user, { transaction_id: coupon, account_id: bond });
      expect(
        await runWithTokenActor(limited, () => refused(() => service.unlinkReceipt(ws, coupon)))
      ).toBeInstanceOf(TokenLimitError);
      expect(fixture.memory.db.select().from(schema.scheduleReceipts).all()).toHaveLength(1);
    });

    test('a category-limited token can link only inside its categories', async () => {
      await service.upsert(ws, user, bond, GOV_BOND);
      const coupon = receipt('2026-04-17', '16500000');
      expect(
        await runWithTokenActor(actor({ category_ids: ['another-category'] }), () =>
          refused(() => service.linkReceipt(ws, user, { transaction_id: coupon, account_id: bond }))
        )
      ).toBeInstanceOf(TokenLimitError);
      await runWithTokenActor(actor({ category_ids: [interest] }), () =>
        service.linkReceipt(ws, user, { transaction_id: coupon, account_id: bond })
      );
      expect(fixture.memory.db.select().from(schema.scheduleReceipts).all()).toHaveLength(1);
    });
  });

  test('the accounts with a schedule are listed whatever the year', async () => {
    expect(await service.scheduledAccountIds(ws)).toEqual([]);
    await service.upsert(ws, user, bond, GOV_BOND);
    expect(await service.scheduledAccountIds(ws)).toEqual([bond]);
  });

  test('removing a schedule removes its overrides, steps and links but not the transactions', async () => {
    await service.upsert(ws, user, bond, GOV_BOND);
    await service.setOverride(ws, user, bond, '2027-04', { amount: '1' });
    await service.addRateStep(ws, bond, { effective_from: '2027-01-01', rate_pct: '7' });
    const coupon = receipt('2026-04-17', '16500000');
    await service.linkReceipt(ws, user, { transaction_id: coupon, account_id: bond });

    expect(await service.remove(ws, bond)).toBe(true);
    expect(await service.remove(ws, bond)).toBe(false);
    expect(await service.getDetail(ws, bond)).toEqual({
      schedule: null,
      overrides: [],
      rate_steps: [],
    });
    const { realized } = await service.getYear(ws, { year: 2026 }, NOW);
    expect(realized.passive_totals.total).toBe('16500000');
  });

  test('saving the terms again keeps hand edits', async () => {
    await service.upsert(ws, user, bond, GOV_BOND);
    await service.setOverride(ws, user, bond, '2027-04', {
      amount: '17000000',
      note: 'long first',
    });
    await service.upsert(ws, user, bond, { ...GOV_BOND, coupon_rate_pct: '7' });
    const detail = await service.getDetail(ws, bond);
    expect(detail.schedule).toMatchObject({ coupon_rate_pct: '7', principal: '500000000' });
    expect(detail.overrides).toEqual([
      { month: '2027-04', amount: '17000000', note: 'long first' },
    ]);
  });

  describe('expenses for a calendar year', () => {
    const template = (values: Partial<typeof schema.recurringTemplates.$inferInsert>) => {
      const category = fixture.addCategory({ name: `Cat ${nanoid(4)}` });
      fixture.memory.db
        .insert(schema.recurringTemplates)
        .values({
          id: nanoid(),
          workspace_id: ws,
          created_by_user_id: user,
          name: 'Bill',
          type: 'expense',
          amount: '1000000',
          currency: 'IDR',
          category_id: category,
          account_id: bank,
          day_of_month: 5,
          start_date: '2025-01-05',
          ...values,
        })
        .run();
    };

    test('bills repeat all year and an installment counts down to its last payment', async () => {
      template({ name: 'Internet' });
      template({
        name: 'Car loan',
        amount: '4000000',
        is_installment: true,
        total_occurrences: 48,
        starting_occurrence_number: 40,
        start_date: '2026-12-05',
      });
      template({ name: 'Old income', type: 'income' });

      const result = await service.getExpensesYear(ws, { year: 2027 }, NOW);
      expect(result.rows.map((row) => [row.name, row.kind, row.total_converted])).toEqual([
        ['Car loan', 'installment', '32000000'],
        ['Internet', 'bill', '12000000'],
      ]);
      const loan = result.rows[0]!;
      expect(loan.months[0]).toMatchObject({ amount: '4000000', installment_number: 41 });
      expect(loan.months[7]).toMatchObject({ installment_number: 48, is_last: true });
      expect(loan.months[8]).toMatchObject({ amount: null, installment_number: null });
      expect(loan.installment).toEqual({
        total: 48,
        end_month: '2027-08',
        monthly_converted: '4000000',
      });
      expect(result.ending).toEqual([
        {
          name: 'Car loan',
          end_month: '2027-08',
          monthly_freed: '4000000',
          annual_freed: '48000000',
        },
      ]);
      expect(result.totals.months[0]).toBe('5000000');
      expect(result.totals.months[11]).toBe('1000000');
      expect(result.totals.total).toBe('44000000');
      expect(result.groups.map((group) => [group.kind, group.total])).toEqual([
        ['installment', '32000000'],
        ['bill', '12000000'],
      ]);
    });

    test('a template completed during the year still shows its earlier months', async () => {
      template({ name: 'Paid off', end_date: '2026-03-31', status: 'completed' });
      template({ name: 'Cancelled', status: 'cancelled' });
      const result = await service.getExpensesYear(ws, { year: 2026 }, NOW);
      expect(result.rows.map((row) => row.name)).toEqual(['Paid off']);
      expect(result.rows[0]!.months.map((month) => month.amount).slice(0, 4)).toEqual([
        '1000000',
        '1000000',
        '1000000',
        null,
      ]);
    });

    test('a template closed by hand, with no end in its terms, has no payment after today', async () => {
      template({ name: 'Old gym', status: 'completed' });
      // NOW is 19 December 2026 and the bill is due on the 5th
      const year2026 = await service.getExpensesYear(ws, { year: 2026 }, NOW);
      expect(year2026.rows[0]!.months.filter((month) => month.amount !== null)).toHaveLength(12);
      const year2027 = await service.getExpensesYear(ws, { year: 2027 }, NOW);
      expect(year2027.rows).toEqual([]);
      expect(year2027.totals.total).toBe('0');
    });

    test('a paused template is listed but left out of the totals', async () => {
      template({ name: 'Gym', status: 'paused' });
      template({ name: 'Internet' });
      const result = await service.getExpensesYear(ws, { year: 2027 }, NOW);
      expect(result.rows.map((row) => [row.name, row.status])).toEqual([
        ['Gym', 'paused'],
        ['Internet', 'active'],
      ]);
      expect(result.totals.total).toBe('12000000');
    });

    test('a quarterly bill lands every third month', async () => {
      template({ name: 'Insurance', interval_count: 3, start_date: '2026-02-05' });
      const result = await service.getExpensesYear(ws, { year: 2027 }, NOW);
      expect(
        result.rows[0]!.months.filter((month) => month.amount !== null).map((month) => month.month)
      ).toEqual(['2027-02', '2027-05', '2027-08', '2027-11']);
    });
  });

  describe('a run of months across a year end', () => {
    const template = (
      values: Partial<typeof schema.recurringTemplates.$inferInsert>,
      intent: 'consumption' | 'pass_through' = 'consumption'
    ) => {
      const category = fixture.addCategory({ name: `Cat ${nanoid(4)}`, intent });
      fixture.memory.db
        .insert(schema.recurringTemplates)
        .values({
          id: nanoid(),
          workspace_id: ws,
          created_by_user_id: user,
          name: 'Bill',
          type: 'expense',
          amount: '1000000',
          currency: 'IDR',
          category_id: category,
          account_id: bank,
          day_of_month: 5,
          start_date: '2025-01-05',
          ...values,
        })
        .run();
    };

    test('income and counted expenses line up month by month from both years', async () => {
      await service.upsert(ws, user, bond, GOV_BOND);
      const october = receipt('2026-10-17', '16500000');
      await service.linkReceipt(ws, user, { transaction_id: october, account_id: bond });
      template({ name: 'Internet' });
      template({ name: 'Paid back by work', amount: '700000' }, 'pass_through');
      template({ name: 'Gym', status: 'paused' });
      template({
        name: 'Car loan',
        amount: '4000000',
        is_installment: true,
        total_occurrences: 48,
        starting_occurrence_number: 40,
        start_date: '2026-12-05',
      });

      const result = await service.getMonthRange(ws, { from: '2026-09', months: 15 }, NOW);

      expect(result.months[0]).toBe('2026-09');
      expect(result.months[14]).toBe('2027-11');
      expect(result.current_month).toBe('2026-12');
      expect(result.has_holdings).toBe(true);
      const paid = (values: string[]) => result.months.filter((_, index) => values[index] !== '0');
      expect(paid(result.income.totals)).toEqual(['2026-10', '2027-04', '2027-10']);
      expect(result.income.totals[1]).toBe('16500000');
      expect(result.income.groups.map((group) => group.instrument_group)).toEqual([
        'government_bond',
      ]);
      expect(new Set(result.expenses.bills)).toEqual(new Set(['1000000']));
      expect(paid(result.expenses.installments)).toEqual(result.months.slice(3, 12));
      expect(result.expenses.installments[3]).toBe('4000000');
    });

    test('a pass-through template is marked as not counting toward burn', async () => {
      template({ name: 'Paid back by work' }, 'pass_through');
      template({ name: 'Internet' });
      const year = await service.getExpensesYear(ws, { year: 2027 }, NOW);
      expect(year.rows.map((row) => [row.name, row.counts_toward_burn])).toEqual([
        ['Internet', true],
        ['Paid back by work', false],
      ]);
    });

    test('the run marks closed months and reaches into a third year', async () => {
      template({ name: 'Internet' });
      const result = await service.getMonthRange(ws, { from: '2026-09', months: 18 }, NOW);
      expect(result.months[17]).toBe('2028-02');
      expect(result.closed.slice(0, 5)).toEqual([true, true, true, false, false]);
      expect(result.expenses.bills[17]).toBe('1000000');
    });

    test('a currency without a rate is named only for amounts inside the run', async () => {
      // A foreign passive receipt before the run has no rate; nothing in the run needs one
      receipt('2026-02-10', '100', bank, 'USD');
      const before = await service.getMonthRange(ws, { from: '2026-09', months: 15 }, NOW);
      expect(before.missing_fx).toEqual([]);

      template({ name: 'Cloud', currency: 'USD', amount: '20' });
      const after = await service.getMonthRange(ws, { from: '2026-09', months: 15 }, NOW);
      expect(after.missing_fx).toEqual(['USD']);
      expect(new Set(after.expenses.bills)).toEqual(new Set(['0']));
    });

    test('a holding that matured before the run is not shown as a row of zeros', async () => {
      await service.upsert(ws, user, bond, { ...GOV_BOND, maturity_date: '2026-04-17' });
      const year = await service.getYear(ws, { year: 2026 }, NOW);
      expect(year.holdings).toHaveLength(1);

      const result = await service.getMonthRange(ws, { from: '2026-09', months: 15 }, NOW);
      expect(result.has_holdings).toBe(false);
      expect(result.income.groups).toEqual([]);
    });

    test('a template completed by hand counts until today and not after', async () => {
      template({ name: 'Old gym', status: 'completed' });
      const result = await service.getMonthRange(ws, { from: '2026-09', months: 6 }, NOW);
      expect(result.expenses.bills).toEqual(['1000000', '1000000', '1000000', '1000000', '0', '0']);
    });

    test('USD amounts convert at each side of the year end by the schedule rule', async () => {
      const usdBond = fixture.addAccount({
        name: 'USD Bond',
        type: 'bond',
        balance: '40000',
        currency: 'USD',
      });
      await service.upsert(ws, user, usdBond, {
        ...GOV_BOND,
        principal: '40000',
        coupon_rate_pct: '4.8',
        first_payment_date: '2025-01-19',
        purchase_date: '2024-11-01',
        maturity_date: '2050-01-19',
      });
      await new ExchangeRateService(fixture.memory.db).upsertMany(ws, user, [
        { base_currency: 'USD', quote_currency: 'IDR', month: '2026-01', rate: '16250' },
        { base_currency: 'USD', quote_currency: 'IDR', month: '2026-11', rate: '16600' },
      ]);
      template({ name: 'Cloud', currency: 'USD', amount: '20' });

      const result = await service.getMonthRange(ws, { from: '2026-09', months: 15 }, NOW);
      expect(result.missing_fx).toEqual([]);
      // Closed months use their own stored rate or the closest earlier one; open months the latest
      expect(result.expenses.bills.slice(0, 5)).toEqual([
        '325000',
        '325000',
        '332000',
        '332000',
        '332000',
      ]);
      expect(result.income.totals[4]).toBe('15936000');
      expect(result.income.totals[10]).toBe('15936000');
      expect(result.future_fx).toMatchObject({ currency: 'USD', rate: '16600', month: '2026-11' });
    });

    test('a workspace without holdings says so', async () => {
      const result = await service.getMonthRange(ws, { from: '2026-12', months: 2 }, NOW);
      expect(result.has_holdings).toBe(false);
      expect(result.income.totals).toEqual(['0', '0']);
    });
  });
});
