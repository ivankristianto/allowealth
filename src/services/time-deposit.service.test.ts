import { beforeEach, describe, expect, test } from 'bun:test';
import { and, eq, isNull } from 'drizzle-orm';
import * as schema from '@/db/schema/sqlite';
import { resetCacheManager } from '@/lib/cache';
import { AccountService } from './account.service';
import { ScheduleService } from './schedule.service';
import { ServiceError } from './service-errors';
import { TimeDepositService } from './time-deposit.service';
import { createFinanceFixture, type FinanceFixture } from './test-helpers/finance-fixtures';

const NOW = new Date('2026-12-19T03:00:00Z');

describe('time deposits', () => {
  let fixture: FinanceFixture;
  let schedules: ScheduleService;
  let accounts: AccountService;
  let deposits: TimeDepositService;
  let ws: string;
  let user: string;
  let bank: string;
  let interest: string;

  beforeEach(() => {
    resetCacheManager();
    fixture = createFinanceFixture();
    schedules = new ScheduleService(fixture.memory.db);
    accounts = new AccountService(fixture.memory.db);
    deposits = new TimeDepositService(fixture.memory.db, accounts, schedules);
    ws = fixture.workspaceId;
    user = fixture.userId;
    bank = fixture.addAccount({ name: 'Everyday', type: 'bank_account', balance: '10000000' });
    interest = fixture.addCategory({
      name: 'Interest',
      type: 'income',
      income_source_type: 'passive',
    });
    fixture.addTransaction({ type: 'expense', amount: '1', date: '2026-01-02', accountId: bank });
    fixture.addTransaction({ type: 'expense', amount: '1', date: '2026-11-28', accountId: bank });
  });

  const db = () => fixture.memory.db;
  const scheduleOf = (accountId: string) =>
    db()
      .select()
      .from(schema.accountSchedules)
      .where(eq(schema.accountSchedules.account_id, accountId))
      .get();
  const accountRow = (accountId: string) =>
    db().select().from(schema.accounts).where(eq(schema.accounts.id, accountId)).get();
  const refusal = (run: () => Promise<unknown>) =>
    run().then(
      () => null,
      (caught: unknown) => caught
    );

  const createDeposit = (terms: {
    frequency: 'at_maturity' | 'monthly';
    purchase_date: string;
    maturity_date: string;
    balance?: string;
  }) =>
    deposits.create(
      {
        workspace_id: ws,
        created_by_user_id: user,
        name: 'Sample Deposit',
        type: 'time_deposit',
        category_id: null,
        balance: terms.balance ?? '100000000',
        currency: 'IDR',
      },
      {
        coupon_rate_pct: '6',
        purchase_date: terms.purchase_date,
        maturity_date: terms.maturity_date,
        frequency: terms.frequency,
        payout_account_id: bank,
      }
    );

  const linkInterest = async (depositId: string, date: string, amount: string) => {
    const id = fixture.addTransaction({
      type: 'income',
      amount,
      date,
      accountId: bank,
      categoryId: interest,
    });
    await schedules.linkReceipt(ws, user, { transaction_id: id, account_id: depositId });
  };

  describe('create', () => {
    test('writes the account and its schedule together, with the balance as principal', async () => {
      const account = await createDeposit({
        frequency: 'monthly',
        purchase_date: '2026-06-05',
        maturity_date: '2026-12-05',
      });

      expect(account.type).toBe('time_deposit');
      expect(account.account_class).toBe('non_liquid');
      expect(scheduleOf(account.id)).toMatchObject({
        instrument_group: 'time_deposit',
        principal: '100000000',
        coupon_rate_pct: '6',
        frequency: 'monthly',
        first_payment_date: '2026-07-05',
        purchase_date: '2026-06-05',
        maturity_date: '2026-12-05',
        payout_account_id: bank,
      });
    });

    test('leaves no account behind when the schedule cannot be written', async () => {
      fixture.memory.raw.run(
        `CREATE TRIGGER refuse_schedule BEFORE INSERT ON account_schedules
         BEGIN SELECT RAISE(ABORT, 'refused'); END`
      );

      const caught = await refusal(() =>
        createDeposit({
          frequency: 'at_maturity',
          purchase_date: '2026-09-19',
          maturity_date: '2026-12-19',
        })
      );

      expect(caught).toBeInstanceOf(Error);
      const deposits = db()
        .select()
        .from(schema.accounts)
        .where(eq(schema.accounts.type, 'time_deposit'))
        .all();
      expect(deposits).toEqual([]);
      expect(db().select().from(schema.accountHistory).all()).toHaveLength(1);
    });

    test('refuses terms that mature before they start', async () => {
      const caught = await refusal(() =>
        createDeposit({
          frequency: 'at_maturity',
          purchase_date: '2026-12-01',
          maturity_date: '2026-11-01',
        })
      );
      expect(caught).toBeInstanceOf(ServiceError);
    });
  });

  describe('rollover', () => {
    test('keeps the received monthly payments of the finished term', async () => {
      const { id } = await createDeposit({
        frequency: 'monthly',
        purchase_date: '2026-06-05',
        maturity_date: '2026-12-05',
      });
      const paid = [
        ['2026-07-05', '493151'],
        ['2026-08-05', '509589'],
        ['2026-09-05', '509589'],
        ['2026-10-05', '493151'],
        ['2026-11-05', '509589'],
      ] as const;
      for (const [date, amount] of paid) await linkInterest(id, date, amount);

      await deposits.rollover(
        ws,
        user,
        id,
        {
          maturity_date: '2027-03-05',
          coupon_rate_pct: '5.5',
          interest: { amount: '493151', landing_account_id: bank, category_id: interest },
        },
        NOW
      );

      const year = await schedules.getYear(ws, { year: 2026 }, NOW);
      const holding = year.holdings.find((row) => row.account_id === id)!;
      const received = holding.cells
        .filter((cell) => cell.basis === 'received')
        .map((cell) => [cell.month, cell.amount]);
      expect(received).toEqual([
        ['2026-07', '493151'],
        ['2026-08', '509589'],
        ['2026-09', '509589'],
        ['2026-10', '493151'],
        ['2026-11', '509589'],
        ['2026-12', '493151'],
      ]);
      expect(scheduleOf(id)).toMatchObject({
        purchase_date: '2026-12-05',
        maturity_date: '2027-03-05',
        first_payment_date: '2027-01-05',
        coupon_rate_pct: '5.5',
        principal: '100000000',
      });
    });

    test('waits until the earlier open months of the term are recorded', async () => {
      const { id } = await createDeposit({
        frequency: 'monthly',
        purchase_date: '2026-06-05',
        maturity_date: '2026-12-05',
      });
      const roll = () =>
        deposits.rollover(
          ws,
          user,
          id,
          { maturity_date: '2027-03-05', coupon_rate_pct: '4', interest: null },
          NOW
        );

      expect(await refusal(roll)).toBeInstanceOf(ServiceError);
      expect(scheduleOf(id)?.purchase_date).toBe('2026-06-05');

      await linkInterest(id, '2026-11-05', '509589');
      expect(await refusal(roll)).toBeNull();
    });

    test("the new term's rate outranks a rate change of the finished term", async () => {
      const { id } = await createDeposit({
        frequency: 'monthly',
        purchase_date: '2026-06-05',
        maturity_date: '2026-12-05',
      });
      await schedules.addRateStep(ws, id, { effective_from: '2026-09-05', rate_pct: '6.5' });
      await linkInterest(id, '2026-11-05', '541667');

      await deposits.rollover(
        ws,
        user,
        id,
        { maturity_date: '2027-03-05', coupon_rate_pct: '4', interest: null },
        NOW
      );

      const next = await schedules.getYear(ws, { year: 2027 }, NOW);
      const january = next.holdings.find((row) => row.account_id === id)!.cells[0]!;
      expect(january.amount).toBe('339726');
    });

    test('refuses a deposit that has not matured', async () => {
      const { id } = await createDeposit({
        frequency: 'at_maturity',
        purchase_date: '2026-12-01',
        maturity_date: '2027-03-01',
      });
      const caught = await refusal(() =>
        deposits.rollover(
          ws,
          user,
          id,
          { maturity_date: '2027-06-01', coupon_rate_pct: '4', interest: null },
          NOW
        )
      );
      expect(caught).toBeInstanceOf(ServiceError);
      expect(scheduleOf(id)?.maturity_date).toBe('2027-03-01');
    });
  });

  describe('close', () => {
    test('records the interest, moves the balance to the bank and closes the deposit', async () => {
      const { id } = await createDeposit({
        frequency: 'at_maturity',
        purchase_date: '2026-09-12',
        maturity_date: '2026-12-12',
        balance: '50000000',
      });

      await deposits.close(
        ws,
        user,
        id,
        { landing_account_id: bank, interest: { amount: '747945', category_id: interest } },
        NOW
      );

      expect(accountRow(id)).toMatchObject({ status: 'closed', balance: '0' });
      expect(accountRow(bank)?.balance).toBe('60000000');
      const written = db()
        .select({
          type: schema.transactions.type,
          amount: schema.transactions.amount,
          account: schema.transactions.account_id,
          to: schema.transactions.to_account_id,
        })
        .from(schema.transactions)
        .where(
          and(
            eq(schema.transactions.workspace_id, ws),
            isNull(schema.transactions.deleted_at),
            eq(schema.transactions.transaction_date, new Date('2026-12-12T00:00:00.000Z'))
          )
        )
        .all();
      expect(written.sort((a, b) => a.type.localeCompare(b.type))).toEqual([
        { type: 'income', amount: '747945', account: bank, to: null },
        { type: 'transfer', amount: '50000000', account: id, to: bank },
      ]);
      const year = await schedules.getYear(ws, { year: 2026 }, NOW);
      const december = year.holdings.find((row) => row.account_id === id)!.cells[11]!;
      expect([december.basis, december.amount]).toEqual(['received', '747945']);
    });

    test('writes nothing when the deposit cannot be closed', async () => {
      const { id } = await createDeposit({
        frequency: 'at_maturity',
        purchase_date: '2026-09-12',
        maturity_date: '2026-12-12',
        balance: '50000000',
      });
      fixture.memory.raw.run(
        `CREATE TRIGGER refuse_close BEFORE UPDATE OF status ON accounts
         BEGIN SELECT RAISE(ABORT, 'refused'); END`
      );

      const caught = await refusal(() =>
        deposits.close(
          ws,
          user,
          id,
          { landing_account_id: bank, interest: { amount: '747945', category_id: interest } },
          NOW
        )
      );

      expect(caught).toBeInstanceOf(Error);
      expect(accountRow(id)).toMatchObject({ status: 'active', balance: '50000000' });
      expect(accountRow(bank)?.balance).toBe('10000000');
      expect(db().select().from(schema.scheduleReceipts).all()).toEqual([]);
    });

    test('waits until the earlier open months of the term are recorded', async () => {
      const { id } = await createDeposit({
        frequency: 'monthly',
        purchase_date: '2026-06-05',
        maturity_date: '2026-12-05',
      });

      const caught = await refusal(() =>
        deposits.close(ws, user, id, { landing_account_id: bank, interest: null }, NOW)
      );

      expect(caught).toBeInstanceOf(ServiceError);
      expect(accountRow(id)).toMatchObject({ status: 'active', balance: '100000000' });
    });

    test('refuses to send the money to a non-liquid account', async () => {
      const { id } = await createDeposit({
        frequency: 'at_maturity',
        purchase_date: '2026-09-12',
        maturity_date: '2026-12-12',
      });
      const fund = fixture.addAccount({ name: 'Fund', type: 'mutual_fund', balance: '1' });
      const caught = await refusal(() =>
        deposits.close(ws, user, id, { landing_account_id: fund, interest: null }, NOW)
      );
      expect(caught).toBeInstanceOf(ServiceError);
      expect(accountRow(id)?.status).toBe('active');
    });
  });

  describe('terms for the accounts page', () => {
    test('counts days to maturity and offers the open maturity interest', async () => {
      const matured = await createDeposit({
        frequency: 'at_maturity',
        purchase_date: '2026-09-12',
        maturity_date: '2026-12-12',
      });
      const running = await createDeposit({
        frequency: 'at_maturity',
        purchase_date: '2026-12-01',
        maturity_date: '2027-03-01',
      });

      const terms = await deposits.termsFor(ws, [matured.id, running.id], NOW);

      expect(terms.get(matured.id)).toMatchObject({
        matured: true,
        days_left: -7,
        maturity_interest: '1495890',
        interest_open: true,
      });
      expect(terms.get(running.id)).toMatchObject({
        matured: false,
        days_left: 72,
        interest_open: false,
      });
    });
  });
});
