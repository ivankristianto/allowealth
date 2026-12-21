import { beforeEach, describe, expect, test } from 'bun:test';
import { and, eq, isNull } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import * as schema from '@/db/schema/sqlite';
import { resetCacheManager } from '@/lib/cache';
import type { UpsertScheduleInput } from '@/lib/contracts/schedule';
import { runWithTokenActor, type TokenActor } from '@/lib/token-actor';
import { AnalyticsService } from './analytics.service';
import { ExchangeRateService } from './exchange-rate.service';
import { RecurringTemplateService } from './recurring-template.service';
import { ScheduleService } from './schedule.service';
import { ServiceError, TokenLimitError } from './service-errors';
import { TransactionService } from './transaction.service';
import { createFinanceFixture, type FinanceFixture } from './test-helpers/finance-fixtures';

// 19 December 2026, with records from January to November
const NOW = new Date('2026-12-19T03:00:00Z');

// 100,000,000 at 6% paid monthly on the 10th: 500,000 a month
const MONTHLY_BOND: UpsertScheduleInput = {
  instrument_group: 'government_bond',
  principal: '100000000',
  coupon_rate_pct: '6',
  frequency: 'monthly',
  first_payment_date: '2025-02-10',
  purchase_date: '2025-01-10',
  maturity_date: '2029-01-10',
};

describe('scheduled income', () => {
  let fixture: FinanceFixture;
  let service: ScheduleService;
  let ws: string;
  let user: string;
  let bank: string;
  let bond: string;
  let interest: string;

  beforeEach(async () => {
    resetCacheManager();
    fixture = createFinanceFixture();
    service = new ScheduleService(fixture.memory.db);
    ws = fixture.workspaceId;
    user = fixture.userId;
    bank = fixture.addAccount({ name: 'Everyday', type: 'bank_account', balance: '10000000' });
    bond = fixture.addAccount({ name: 'Retail Bond', type: 'bond', balance: '100000000' });
    interest = fixture.addCategory({
      name: 'Interest',
      type: 'income',
      income_source_type: 'passive',
    });
    fixture.addTransaction({ type: 'expense', amount: '1', date: '2026-01-02', accountId: bank });
    fixture.addTransaction({ type: 'expense', amount: '1', date: '2026-11-28', accountId: bank });
    await service.upsert(ws, user, bond, MONTHLY_BOND);
  });

  const receipt = (date: string, amount: string, accountId = bank) =>
    fixture.addTransaction({ type: 'income', amount, date, accountId, categoryId: interest });
  const linked = async (date: string, month?: string, accountId = bank) => {
    const id = receipt(date, '500000', accountId);
    await service.linkReceipt(ws, user, { transaction_id: id, account_id: bond, month });
    return id;
  };
  const open = async () => (await service.listOpenPayments(ws, {}, NOW)).payments;
  const summary = (rows: Awaited<ReturnType<typeof open>>) =>
    rows.map((row) => `${row.month}:${row.state}:${row.amount}`);
  const record = (month: string, date: string, extra: Record<string, string> = {}) =>
    service.recordPayment(
      ws,
      user,
      {
        account_id: bond,
        month,
        amount: '500000',
        date,
        landing_account_id: bank,
        category_id: interest,
        ...extra,
      },
      NOW
    );
  const liveTransactions = () =>
    fixture.memory.db
      .select()
      .from(schema.transactions)
      .where(and(eq(schema.transactions.workspace_id, ws), isNull(schema.transactions.deleted_at)))
      .all();
  const refusal = (run: () => Promise<unknown>) =>
    run().then(
      () => null,
      (caught: unknown) => caught
    );

  describe('payments of a viewed month', () => {
    const inMonth = async (month: string) =>
      (await service.listMonthPayments(ws, month, NOW)).payments.map(
        (row) => `${row.month}:${row.state}:${row.recordable}`
      );

    test('the current month carries last month while it is unpaid', async () => {
      expect(await inMonth('2026-12')).toEqual(['2026-11:overdue:true', '2026-12:due:true']);
    });

    test('other months show their own payment, recordable only where recordPayment accepts it', async () => {
      expect(await inMonth('2026-11')).toEqual(['2026-11:overdue:true']);
      expect(await inMonth('2026-10')).toEqual(['2026-10:overdue:false']);
      expect(await inMonth('2027-01')).toEqual(['2027-01:upcoming:false']);
      expect(await inMonth('2027-03')).toEqual(['2027-03:upcoming:false']);
    });

    test('a recorded month leaves the queue', async () => {
      await record('2026-12', '2026-12-10');
      expect(await inMonth('2026-12')).toEqual(['2026-11:overdue:true']);
      await record('2026-11', '2026-12-11');
      expect(await inMonth('2026-12')).toEqual([]);
      expect(await inMonth('2026-11')).toEqual([]);
    });

    test('a recorded month comes back as received, dated by its receipt', async () => {
      await record('2026-12', '2026-12-08');
      await record('2026-11', '2026-12-03');
      const december = await service.listMonthPayments(ws, '2026-12', NOW);
      expect(december.payments).toEqual([]);
      // Last month's late payment also shows in the month its money arrived
      expect(
        december.received.map((row) => [row.month, row.received_date, row.amount, row.name])
      ).toEqual([
        ['2026-11', '2026-12-03', '500000', 'Retail Bond'],
        ['2026-12', '2026-12-08', '500000', 'Retail Bond'],
      ]);
      // A late payment belongs to the month it paid, dated when it arrived
      const november = await service.listMonthPayments(ws, '2026-11', NOW);
      expect(november.received.map((row) => [row.month, row.received_date])).toEqual([
        ['2026-11', '2026-12-03'],
      ]);
      // One paid in its own month does not repeat in the next
      expect((await service.listMonthPayments(ws, '2027-01', NOW)).received).toEqual([]);
      expect(await refusal(() => record('2026-12', '2026-12-09'))).toBeInstanceOf(ServiceError);
    });
  });

  describe('open payments', () => {
    test('last month while unpaid, this month and next month, from the schedule', async () => {
      const rows = await open();
      expect(summary(rows)).toEqual([
        '2026-11:overdue:500000',
        '2026-12:due:500000',
        '2027-01:upcoming:500000',
      ]);
      expect(rows.map((row) => [row.recordable, row.estimated_date, row.default_date])).toEqual([
        [true, '2026-11-10', '2026-12-19'],
        [true, '2026-12-10', '2026-12-10'],
        [false, '2027-01-10', '2027-01-10'],
      ]);
      expect(rows[0]).toMatchObject({
        name: 'Retail Bond',
        currency: 'IDR',
        source: 'computed',
        matures: false,
        converted: null,
        landing_account: null,
        category: null,
      });
    });

    test('a counting receipt closes its month, late or on time', async () => {
      await linked('2026-12-03', '2026-11');
      await linked('2026-12-10');
      expect(summary(await open())).toEqual(['2027-01:upcoming:500000']);
    });

    test('the last receipt prefills the landing account and category, unless the account is closed', async () => {
      await linked('2026-11-10');
      const [december] = await open();
      expect(december).toMatchObject({
        month: '2026-12',
        landing_account: { id: bank, name: 'Everyday' },
        category: { id: interest, name: 'Interest' },
      });

      fixture.memory.db
        .update(schema.accounts)
        .set({ status: 'closed' })
        .where(eq(schema.accounts.id, bank))
        .run();
      expect((await open())[0]!.landing_account).toBeNull();
    });

    test('the newest receipt decides when receipts landed in different accounts', async () => {
      const other = fixture.addAccount({ name: 'Other', type: 'bank_account', balance: '0' });
      // Linked newest first, so row order cannot be what picks the answer
      await linked('2026-11-10');
      await linked('2026-10-10', undefined, other);
      expect((await open())[0]!.landing_account).toEqual({ id: bank, name: 'Everyday' });
    });

    test('a stored payout account is prefilled before the learned one', async () => {
      const savings = fixture.addAccount({ name: 'Savings', type: 'bank_account', balance: '0' });
      // No receipt yet: the stored account alone decides
      await service.upsert(ws, user, bond, { ...MONTHLY_BOND, payout_account_id: savings });
      expect((await open())[0]!.landing_account).toEqual({ id: savings, name: 'Savings' });

      // A receipt that landed elsewhere does not override the stored account
      await linked('2026-11-10');
      const [december] = await open();
      expect(december).toMatchObject({
        landing_account: { id: savings, name: 'Savings' },
        category: { id: interest, name: 'Interest' },
      });

      // Cleared again, the learned account comes back
      await service.upsert(ws, user, bond, { ...MONTHLY_BOND, payout_account_id: null });
      expect((await open())[0]!.landing_account).toEqual({ id: bank, name: 'Everyday' });
    });

    test('a closed stored payout account is not prefilled and does not fall back', async () => {
      const savings = fixture.addAccount({ name: 'Savings', type: 'bank_account', balance: '0' });
      await service.upsert(ws, user, bond, { ...MONTHLY_BOND, payout_account_id: savings });
      await linked('2026-11-10');
      fixture.memory.db
        .update(schema.accounts)
        .set({ status: 'closed' })
        .where(eq(schema.accounts.id, savings))
        .run();
      expect((await open())[0]!.landing_account).toBeNull();
    });

    test('a template paying into the stored payout account is flagged before any receipt', async () => {
      const savings = fixture.addAccount({ name: 'Savings', type: 'bank_account', balance: '0' });
      await service.upsert(ws, user, bond, { ...MONTHLY_BOND, payout_account_id: savings });
      fixture.memory.db
        .insert(schema.recurringTemplates)
        .values({
          id: nanoid(),
          workspace_id: ws,
          created_by_user_id: user,
          name: 'Bond coupon',
          type: 'income',
          amount: '500000',
          currency: 'IDR',
          category_id: interest,
          account_id: savings,
          day_of_month: 10,
          start_date: '2026-01-10',
          status: 'active',
        })
        .run();
      const { duplicate_templates } = await service.listOpenPayments(ws, {}, NOW);
      expect(duplicate_templates.map((entry) => [entry.name, entry.account_name])).toEqual([
        ['Bond coupon', 'Savings'],
      ]);
    });

    test('an override replaces the amount, and an override of zero removes the month', async () => {
      await service.setOverride(ws, user, bond, '2026-12', { amount: '480000' });
      await service.setOverride(ws, user, bond, '2027-01', { amount: '0' });
      const rows = await open();
      expect(summary(rows)).toEqual(['2026-11:overdue:500000', '2026-12:due:480000']);
      expect(rows[1]!.source).toBe('override');
    });

    test('a rate step changes the expected amount', async () => {
      await service.addRateStep(ws, bond, { effective_from: '2026-11-10', rate_pct: '4.8' });
      expect(summary(await open())).toEqual([
        '2026-11:overdue:500000',
        '2026-12:due:400000',
        '2027-01:upcoming:400000',
      ]);
    });

    test('at maturity only the last coupon is offered, never the principal', async () => {
      await service.upsert(ws, user, bond, { ...MONTHLY_BOND, maturity_date: '2026-12-10' });
      const rows = await open();
      expect(rows.map((row) => row.month)).toEqual(['2026-11', '2026-12']);
      expect(rows[1]).toMatchObject({ matures: true, principal: '100000000' });
      expect(Number(rows[1]!.amount)).toBeLessThan(1000000);
    });

    test('a sold holding has no rows', async () => {
      await service.upsert(ws, user, bond, { ...MONTHLY_BOND, disposed_on: '2026-12-01' });
      expect(await open()).toEqual([]);
    });

    test('a matured holding has no rows after its maturity window', async () => {
      await service.upsert(ws, user, bond, { ...MONTHLY_BOND, maturity_date: '2026-09-10' });
      expect(await open()).toEqual([]);
    });

    test('a USD holding is listed in USD with the primary amount for reference', async () => {
      const usdBond = fixture.addAccount({
        name: 'Dollar Bond',
        type: 'bond',
        balance: '12000',
        currency: 'USD',
      });
      await service.upsert(ws, user, usdBond, {
        ...MONTHLY_BOND,
        principal: '12000',
        coupon_rate_pct: '5',
      });
      await new ExchangeRateService(fixture.memory.db).upsertMany(ws, user, [
        { base_currency: 'USD', quote_currency: 'IDR', month: '2026-11', rate: '16600' },
      ]);
      const december = (await service.listOpenPayments(ws, { accountId: usdBond }, NOW))
        .payments[1];
      expect(december).toMatchObject({
        currency: 'USD',
        amount: '50.00',
        converted: '830000',
      });

      // With December stored too, November keeps its own rate and later months take the latest
      await new ExchangeRateService(fixture.memory.db).upsertMany(ws, user, [
        { base_currency: 'USD', quote_currency: 'IDR', month: '2026-12', rate: '17000' },
      ]);
      const rows = (await service.listOpenPayments(ws, { accountId: usdBond }, NOW)).payments;
      expect(rows.map((row) => [row.month, row.converted])).toEqual([
        ['2026-11', '830000'],
        ['2026-12', '850000'],
        ['2027-01', '850000'],
      ]);
    });

    test('the landing choices leave out debt accounts and put everyday accounts first', async () => {
      fixture.addAccount({ name: 'Card', type: 'credit_card', balance: '0' });
      const fund = fixture.addAccount({ name: 'A Fund', type: 'mutual_fund', balance: '0' });
      const { account_groups } = await service.paymentFormChoices(ws);
      expect(
        account_groups.map((group) => [group.label, group.accounts.map((a) => a.name)])
      ).toEqual([
        ['Bank and cash', ['Everyday']],
        ['Investments and other', ['A Fund', 'Retail Bond']],
      ]);
      expect(account_groups.flatMap((group) => group.accounts).map((a) => a.id)).toContain(fund);
    });

    test('a passive income template paying into a landing account is flagged', async () => {
      await linked('2026-11-10');
      const templateId = nanoid();
      fixture.memory.db
        .insert(schema.recurringTemplates)
        .values({
          id: templateId,
          workspace_id: ws,
          created_by_user_id: user,
          name: 'Bond coupon',
          type: 'income',
          amount: '500000',
          currency: 'IDR',
          category_id: interest,
          account_id: bank,
          day_of_month: 10,
          start_date: '2026-01-10',
          status: 'active',
        })
        .run();
      const result = await service.listOpenPayments(ws, {}, NOW);
      expect(result.duplicate_templates).toEqual([
        {
          template_id: templateId,
          name: 'Bond coupon',
          amount: '500000',
          currency: 'IDR',
          account_name: 'Everyday',
          holding_names: ['Retail Bond'],
        },
      ]);

      const confirmed = receipt('2026-10-10', '500000');
      fixture.memory.db
        .insert(schema.recurringOccurrences)
        .values([
          {
            id: nanoid(),
            template_id: templateId,
            workspace_id: ws,
            due_date: '2026-10-10',
            occurrence_number: 10,
            status: 'confirmed',
            transaction_id: confirmed,
          },
          {
            id: nanoid(),
            template_id: templateId,
            workspace_id: ws,
            due_date: '2099-01-10',
            occurrence_number: 999,
            status: 'pending',
          },
        ])
        .run();
      const completed = await new RecurringTemplateService(fixture.memory.db).complete(
        templateId,
        ws,
        user
      );
      expect(completed.status).toBe('completed');
      const occurrences = fixture.memory.db
        .select({ status: schema.recurringOccurrences.status })
        .from(schema.recurringOccurrences)
        .all();
      expect(occurrences).toEqual([{ status: 'confirmed' }]);
      expect((await service.listOpenPayments(ws, {}, NOW)).duplicate_templates).toEqual([]);
    });
  });

  describe('next holding payments', () => {
    const next = async () => (await service.listNextHoldingPayments(ws, NOW)).payments;
    const brief = (rows: Awaited<ReturnType<typeof next>>) =>
      rows.map((row) => `${row.name}:${row.month}:${row.amount}:${row.frequency}`);

    test('one row per holding: last month while unpaid, else its next open month', async () => {
      expect(brief(await next())).toEqual(['Retail Bond:2026-11:500000:monthly']);
      await linked('2026-11-10');
      expect(brief(await next())).toEqual(['Retail Bond:2026-12:500000:monthly']);
      await linked('2026-12-10');
      const [row] = await next();
      expect(row).toMatchObject({ month: '2027-01', estimated_date: '2027-01-10' });
    });

    test('a deposit paid only at a maturity years away is listed', async () => {
      const deposit = fixture.addAccount({ name: 'Long Deposit', type: 'bond', balance: '0' });
      await service.upsert(ws, user, deposit, {
        ...MONTHLY_BOND,
        instrument_group: 'time_deposit',
        frequency: 'at_maturity',
        first_payment_date: null,
        purchase_date: '2026-01-05',
        maturity_date: '2033-01-05',
      });
      const rows = await next();
      expect(rows.map((row) => [row.name, row.month, row.frequency])).toContainEqual([
        'Long Deposit',
        '2033-01',
        'at_maturity',
      ]);
    });

    test('a payment beyond next month is still the next one', async () => {
      const yearly = fixture.addAccount({ name: 'Yearly Bond', type: 'bond', balance: '0' });
      await service.upsert(ws, user, yearly, {
        ...MONTHLY_BOND,
        frequency: 'annual',
        first_payment_date: '2025-06-15',
        purchase_date: '2025-01-15',
      });
      expect(brief(await next())).toEqual([
        'Retail Bond:2026-11:500000:monthly',
        'Yearly Bond:2027-06:6000000:annual',
      ]);
    });

    test('pays into the stored payout account, else the learned one', async () => {
      await linked('2026-11-10');
      expect((await next())[0]!.landing_account).toEqual({ id: bank, name: 'Everyday' });
      const savings = fixture.addAccount({ name: 'Savings', type: 'bank_account', balance: '0' });
      await service.upsert(ws, user, bond, { ...MONTHLY_BOND, payout_account_id: savings });
      expect((await next())[0]!.landing_account).toEqual({ id: savings, name: 'Savings' });
    });

    test('matured, sold and closed holdings with nothing ahead are left out', async () => {
      await service.upsert(ws, user, bond, { ...MONTHLY_BOND, maturity_date: '2026-10-10' });
      expect(await next()).toEqual([]);
      await service.upsert(ws, user, bond, { ...MONTHLY_BOND, disposed_on: '2026-12-01' });
      expect(await next()).toEqual([]);
    });
  });

  describe('recording a payment', () => {
    test('creates one income transaction and one link, and the month reads received', async () => {
      const result = await record('2026-12', '2026-12-10');
      expect(result).toMatchObject({ account_id: bond, month: '2026-12', due_month: null });

      const created = liveTransactions().filter((row) => row.type === 'income');
      expect(created).toHaveLength(1);
      expect(created[0]).toMatchObject({
        id: result.transaction_id,
        account_id: bank,
        amount: '500000',
        category_id: interest,
      });
      const links = fixture.memory.db.select().from(schema.scheduleReceipts).all();
      expect(links).toHaveLength(1);
      expect(links[0]).toMatchObject({ transaction_id: result.transaction_id, account_id: bond });
    });

    test('a late payment carries the month it was due', async () => {
      const result = await record('2026-11', '2026-12-05');
      expect(result.due_month).toBe('2026-11');
      const year = await service.getYear(ws, { year: 2026 }, NOW);
      expect(year.holdings[0]!.cells[10]).toMatchObject({ basis: 'received', amount: '500000' });
      expect(year.holdings[0]!.cells[11]!.basis).toBe('scheduled');
    });

    test('refuses next month, a received month, a date outside the window, a debt account and the wrong category or account', async () => {
      const salary = fixture.addCategory({ name: 'Salary', type: 'income' });
      const usdBank = fixture.addAccount({
        name: 'Dollar savings',
        type: 'bank_account',
        balance: '0',
        currency: 'USD',
      });
      const card = fixture.addAccount({ name: 'Card', type: 'credit_card', balance: '0' });
      const cases: Array<[() => Promise<unknown>, string]> = [
        [() => record('2026-12', '2026-12-10', { landing_account_id: card }), 'debt account'],
        [() => record('2027-01', '2026-12-18'), "Next month's payment"],
        [() => record('2026-12', '2026-10-30'), 'dated in the month it pays'],
        [() => record('2026-12', '2026-12-10', { category_id: salary }), 'passive category'],
        [
          () => record('2026-12', '2026-12-10', { landing_account_id: usdBank }),
          "holding's currency",
        ],
      ];
      for (const [run, message] of cases) {
        const error = await refusal(run);
        expect(error).toBeInstanceOf(ServiceError);
        expect((error as Error).message).toContain(message);
      }

      await record('2026-12', '2026-12-10');
      const again = await refusal(() => record('2026-12', '2026-12-11'));
      expect(again).toMatchObject({ statusCode: 409 });
      expect(liveTransactions().filter((row) => row.type === 'income')).toHaveLength(1);
    });

    const allTransactions = () =>
      fixture.memory.db
        .select({ id: schema.transactions.id })
        .from(schema.transactions)
        .where(eq(schema.transactions.type, 'income'))
        .all();
    const transactionAudits = () =>
      fixture.memory.db
        .select({ entity_id: schema.auditLogs.entity_id })
        .from(schema.auditLogs)
        .where(eq(schema.auditLogs.entity_type, 'transaction'))
        .all();

    test('writes the transaction, its audit row and the link together', async () => {
      const result = await record('2026-12', '2026-12-10');
      expect(transactionAudits()).toEqual([{ entity_id: result.transaction_id }]);
    });

    for (const table of ['schedule_receipts', 'audit_logs', 'transactions']) {
      test(`a failed insert into ${table} leaves nothing behind`, async () => {
        fixture.memory.raw.run(
          `CREATE TRIGGER fail_${table} BEFORE INSERT ON ${table}
           BEGIN SELECT RAISE(ABORT, 'forced failure'); END;`
        );
        const error = await refusal(() => record('2026-12', '2026-12-10'));
        expect((error as Error).message).toContain('forced failure');
        // Not even a soft-deleted row: the whole write rolled back
        expect(allTransactions()).toEqual([]);
        expect(fixture.memory.db.select().from(schema.scheduleReceipts).all()).toEqual([]);
        expect(transactionAudits()).toEqual([]);
      });
    }

    test('two submits that both pass the open check still record the month once', async () => {
      // Hold every submit after its checks until both have passed them, then let them write
      const transactions = new TransactionService(fixture.memory.db);
      const prepare = transactions.prepareCreate.bind(transactions);
      let release!: () => void;
      const bothChecked = new Promise<void>((resolve) => (release = resolve));
      let arrived = 0;
      transactions.prepareCreate = async (...args) => {
        const prepared = await prepare(...args);
        arrived += 1;
        if (arrived === 2) release();
        await bothChecked;
        return prepared;
      };
      const racing = new ScheduleService(fixture.memory.db, transactions);
      const submit = () =>
        refusal(() =>
          racing.recordPayment(
            ws,
            user,
            {
              account_id: bond,
              month: '2026-12',
              amount: '500000',
              date: '2026-12-10',
              landing_account_id: bank,
              category_id: interest,
            },
            NOW
          )
        );

      const outcomes = await Promise.all([submit(), submit()]);
      expect(outcomes.filter((outcome) => outcome === null)).toHaveLength(1);
      expect(outcomes.find((outcome) => outcome !== null)).toMatchObject({
        statusCode: 409,
        message: 'A receipt already counts for this month',
      });
      expect(allTransactions()).toHaveLength(1);
      expect(fixture.memory.db.select().from(schema.scheduleReceipts).all()).toHaveLength(1);
    });

    test('a category-limited app password cannot record outside its categories', async () => {
      const actor = (categoryIds: string[]): TokenActor => ({
        kind: 'app_password',
        tokenId: 'pat_payments',
        tokenName: 'Agent',
        userId: user,
        workspaceId: ws,
        limits: { category_ids: categoryIds },
      });
      expect(
        await runWithTokenActor(actor(['another-category']), () =>
          refusal(() => record('2026-12', '2026-12-10'))
        )
      ).toBeInstanceOf(TokenLimitError);
      expect(liveTransactions().filter((row) => row.type === 'income')).toEqual([]);

      await runWithTokenActor(actor([interest]), () => record('2026-12', '2026-12-10'));
      expect(fixture.memory.db.select().from(schema.scheduleReceipts).all()).toHaveLength(1);
    });

    test('is counted once: schedule cell, scheduled income and FIRE passive income', async () => {
      // Unlinked passive income in the same month, to show it stays separate
      receipt('2026-12-12', '25000');
      await record('2026-12', '2026-12-10');

      const year = await service.getYear(ws, { year: 2026 }, NOW);
      expect(year.holdings[0]!.cells[11]).toMatchObject({ basis: 'received', amount: '500000' });
      expect(year.realized.passive.map((row) => [row.name, row.months[11]])).toEqual([
        ['Interest', '25000'],
      ]);
      expect(year.realized.passive_income_totals.months[11]).toBe('525000');

      expect(summary(await open())).toEqual(['2026-11:overdue:500000', '2027-01:upcoming:500000']);

      const fire = await new AnalyticsService(fixture.memory.db).getFireSummary(
        ws,
        { start_date: '2026-12-01', end_date: '2026-12-31' },
        NOW
      );
      expect(fire.kpis.passive_income_total).toBe('525000');
    });
  });
});
