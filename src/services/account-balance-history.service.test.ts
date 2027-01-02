import { beforeEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import * as schema from '@/db/schema/sqlite';
import { monthKey } from '@/lib/accounts/balance-history';
import { resetCacheManager } from '@/lib/cache';
import { AccountBalanceHistoryService } from './account-balance-history.service';
import { AccountService } from './account.service';
import { ServiceErrorCode } from './service-errors';
import { createFinanceFixture, type FinanceFixture } from './test-helpers/finance-fixtures';

const CURRENT = { year: 2024, month: 6 };
const RANGE = { selected: CURRENT, current: CURRENT, timeZone: 'UTC' };

describe('AccountBalanceHistoryService', () => {
  let fixture: FinanceFixture;
  let service: AccountBalanceHistoryService;

  beforeEach(() => {
    resetCacheManager();
    fixture = createFinanceFixture();
    service = new AccountBalanceHistoryService(fixture.memory.db as never);
  });

  const setBalance = (id: string, balance: string, date: string) => {
    const recordedAt = new Date(`${date}T09:00:00Z`);
    fixture.memory.db
      .insert(schema.accountHistory)
      .values({ id: `${id}-${date}`, account_id: id, balance, recorded_at: recordedAt })
      .run();
    fixture.memory.db
      .update(schema.accounts)
      .set({ balance, last_updated: recordedAt })
      .where(eq(schema.accounts.id, id))
      .run();
  };
  const monthsOf = async (id: string) =>
    (await service.getMonths(id, fixture.workspaceId, RANGE)).months;

  test('counts transfers on both sides, received amounts and no deleted row', async () => {
    const bank = fixture.addAccount({
      name: 'Bank',
      type: 'bank_account',
      balance: '1000',
      openedAt: '2024-05-02',
    });
    const dollars = fixture.addAccount({
      name: 'Dollars',
      type: 'bank_account',
      balance: '100',
      currency: 'USD',
    });
    const add = (type: 'income' | 'expense' | 'transfer', amount: string, from: string, to = '') =>
      fixture.addTransaction({
        type,
        amount,
        date: '2024-06-05',
        accountId: from,
        toAccountId: to || undefined,
      });
    add('income', '500.10', bank);
    add('expense', '50.20', bank);
    add('transfer', '25', bank, dollars);
    const exchange = add('transfer', '10', dollars, bank);
    fixture.memory.db
      .update(schema.transactions)
      .set({ to_amount: '160' })
      .where(eq(schema.transactions.id, exchange))
      .run();
    fixture.addTransaction({
      type: 'expense',
      amount: '999',
      date: '2024-06-06',
      accountId: bank,
      deleted: true,
    });
    setBalance(bank, '1584.90', '2024-06-20');

    const june = (await monthsOf(bank)).at(-1)!;
    expect(june.start?.toNumber()).toBe(1000);
    expect(june.moneyIn.toNumber()).toBe(660.1);
    expect(june.moneyOut.toNumber()).toBe(75.2);
    expect(june.unexplained.toNumber()).toBe(0);
  });

  test('shows a transfer that never moved the balance as not explained', async () => {
    const bank = fixture.addAccount({ name: 'Bank', type: 'bank_account', balance: '1000' });
    const cash = fixture.addAccount({ name: 'Cash', type: 'cash', balance: '0' });
    fixture.addTransaction({
      type: 'transfer',
      amount: '300',
      date: '2024-06-05',
      accountId: bank,
      toAccountId: cash,
    });
    setBalance(bank, '1000', '2024-06-20');

    const june = (await monthsOf(bank)).at(-1)!;
    expect(june.moneyOut.toNumber()).toBe(300);
    expect(june.unexplained.toNumber()).toBe(300);
  });

  test('gives every month the closing balance the accounts list uses', async () => {
    const bank = fixture.addAccount({ name: 'Bank', type: 'bank_account', balance: '1000' });
    const card = fixture.addAccount({ name: 'Card', type: 'credit_card', balance: '200' });
    setBalance(bank, '900', '2024-02-11');
    setBalance(bank, '750', '2024-04-30');
    for (const [date, amount] of [
      ['2024-02-29', '80'],
      ['2024-04-01', '45.50'],
      ['2024-05-31', '10'],
    ] as const) {
      fixture.addTransaction({ type: 'expense', amount, date, accountId: card });
    }
    fixture.memory.db
      .update(schema.accounts)
      .set({ balance: '335.50' })
      .where(eq(schema.accounts.id, card))
      .run();

    const accounts = new AccountService(fixture.memory.db as never);
    for (const id of [bank, card]) {
      const months = await monthsOf(id);
      expect(months.map(monthKey)).toContain('2024-01');
      for (const month of months.slice(0, -1)) {
        const closing = await accounts.getLastBalanceBefore(
          id,
          fixture.workspaceId,
          month.year,
          month.month + 1
        );
        expect(month.end.toNumber()).toBe(Number(closing));
      }
    }
  });

  test('uses the correction when two balances share a date, like the page strip', async () => {
    const bank = fixture.addAccount({ name: 'Bank', type: 'bank_account', balance: '1000' });
    const accounts = new AccountService(fixture.memory.db as never);
    const recordedAt = new Date('2024-05-20T12:00:00Z');
    for (const balance of ['5000', '500']) {
      await accounts.updateBalance(bank, fixture.workspaceId, { balance, recorded_at: recordedAt });
    }

    const [may, june] = (await monthsOf(bank)).slice(-2);
    expect(may!.end.toNumber()).toBe(500);
    expect(june!.start?.toNumber()).toBe(500);
    expect(await accounts.getLastBalanceBefore(bank, fixture.workspaceId, 2024, 6)).toBe('500');
  });

  test('counts a transfer that the recorded balance already includes', async () => {
    const bank = fixture.addAccount({ name: 'Bank', type: 'bank_account', balance: '1000' });
    const cash = fixture.addAccount({ name: 'Cash', type: 'cash', balance: '0' });
    setBalance(bank, '700', '2024-05-20');
    const transfer = fixture.addTransaction({
      type: 'transfer',
      amount: '300',
      date: '2024-05-05',
      accountId: bank,
      toAccountId: cash,
    });
    fixture.memory.db
      .insert(schema.accountHistory)
      .values({
        id: 'already-counted',
        account_id: bank,
        balance: '700',
        recorded_at: new Date('2024-06-03T09:00:00Z'),
        transaction_id: transfer,
        balance_change: null,
        transfer_side: 'from',
      })
      .run();

    const [may, june] = (await monthsOf(bank)).slice(-2);
    expect(may!.moneyOut.toNumber()).toBe(300);
    expect(may!.unexplained.toNumber()).toBe(0);
    expect(june!.isRecorded).toBe(false);
    expect(june!.end.toNumber()).toBe(700);
  });

  test('reads contributions of an investment', async () => {
    const fund = fixture.addAccount({ name: 'Fund', type: 'mutual_fund', balance: '1000' });
    fixture.memory.db
      .insert(schema.accountCashflows)
      .values({
        id: 'flow',
        workspace_id: fixture.workspaceId,
        account_id: fund,
        type: 'contribution',
        amount: '100',
        currency: 'IDR',
        flow_date: '2024-06-01',
      })
      .run();
    setBalance(fund, '1130', '2024-06-20');

    const history = await service.getMonths(fund, fixture.workspaceId, RANGE);
    expect(history.tracksMoneyMoved).toBe(true);
    expect(history.months.at(-1)!.contributions.toNumber()).toBe(100);
    expect(history.months.at(-1)!.unexplained.toNumber()).toBe(30);
  });

  describe('month ends for the list', () => {
    const ZONE = 'Asia/Jakarta';
    const entry = (id: string, balance: string, recordedAt: string) =>
      fixture.memory.db
        .insert(schema.accountHistory)
        .values({
          id: `${id}-${recordedAt}-${balance}`,
          account_id: id,
          balance,
          recorded_at: new Date(recordedAt),
        })
        .run();
    const listed = () =>
      fixture.memory.db
        .select()
        .from(schema.accounts)
        .where(eq(schema.accounts.workspace_id, fixture.workspaceId))
        .all();

    function addEveryKindOfAccount() {
      const add = fixture.addAccount;
      const old = add({ name: 'Old', type: 'bank_account', balance: '1', openedAt: '2022-03-01' });
      entry(old, '900', '2023-11-02T00:00:00Z');
      const income = fixture.addTransaction({
        type: 'income',
        amount: '5',
        date: '2024-05-05',
        accountId: old,
      });
      fixture.memory.db
        .insert(schema.accountHistory)
        .values({
          id: 'not-a-balance',
          account_id: old,
          balance: '9999',
          recorded_at: new Date('2024-05-05T09:00:00Z'),
          transaction_id: income,
        })
        .run();
      const sameMoment = add({ name: 'Same moment', type: 'bank_account', balance: '1000' });
      entry(sameMoment, '5000', '2024-03-20T12:00:00Z');
      entry(sameMoment, '500', '2024-03-20T12:00:00Z');
      const monthEdge = add({ name: 'Month edge', type: 'bond', balance: '100' });
      entry(monthEdge, '110', '2024-02-29T16:59:59Z');
      entry(monthEdge, '120', '2024-02-29T17:00:00Z');
      add({ name: 'Opened in April', type: 'cash', balance: '70', openedAt: '2024-04-10' });
      const closed = add({ name: 'Closed', type: 'bank_account', balance: '0', status: 'closed' });
      entry(closed, '300', '2024-02-10T00:00:00Z');
      entry(closed, '0', '2024-05-10T00:00:00Z');
      const noEntries = add({ name: 'No entries', type: 'loan', balance: '40' });
      fixture.memory.db
        .delete(schema.accountHistory)
        .where(eq(schema.accountHistory.account_id, noEntries))
        .run();
      const card = add({ name: 'Card', type: 'credit_card', balance: '200' });
      const datedCard = add({ name: 'Dated card', type: 'credit_card', balance: '200' });
      fixture.memory.db
        .update(schema.accounts)
        .set({ card_balance_as_of: '2024-03-15' })
        .where(eq(schema.accounts.id, datedCard))
        .run();
      for (const accountId of [card, datedCard]) {
        for (const [date, amount] of [
          ['2024-02-29', '80'],
          ['2024-04-01', '45.50'],
          ['2024-05-31', '10'],
        ] as const) {
          fixture.addTransaction({ type: 'expense', amount, date, accountId });
        }
        fixture.addTransaction({
          type: 'transfer',
          amount: '60',
          date: '2024-04-20',
          accountId: old,
          toAccountId: accountId,
        });
      }
    }

    test('a card answer about a same-day balance counts as in Balance history', async () => {
      const card = fixture.addAccount({ name: 'Card', type: 'credit_card', balance: '500' });
      const setCard = (values: Partial<typeof schema.accounts.$inferInsert>) =>
        fixture.memory.db
          .update(schema.accounts)
          .set(values)
          .where(eq(schema.accounts.id, card))
          .run();
      setCard({ card_balance_as_of: '2024-04-10', balance: '420' });
      const refund = fixture.addTransaction({
        type: 'income',
        amount: '80',
        date: '2024-04-10',
        accountId: card,
      });
      const linesOf = async () => {
        const monthEnds = await service.getMonthEnds(listed(), fixture.workspaceId, {
          last: CURRENT,
          isCurrent: true,
          timeZone: ZONE,
        });
        return monthEnds.get(card)!.values.map(Number);
      };
      const shown = async () =>
        (
          await service.getMonths(card, fixture.workspaceId, { ...RANGE, timeZone: ZONE })
        ).months.map((month) => month.end.toNumber());
      const beforeAnswer = await linesOf();
      expect(beforeAnswer).toEqual(await shown());

      fixture.memory.db
        .insert(schema.accountHistory)
        .values({
          id: 'answer',
          account_id: card,
          balance: '9999',
          recorded_at: new Date('2023-12-20T09:00:00Z'),
          transaction_id: refund,
          balance_change: '-80',
          transfer_side: 'to',
          not_in_entered_balance: true,
        })
        .run();
      const afterAnswer = await linesOf();
      expect(afterAnswer).toEqual(await shown());
      expect(afterAnswer).not.toEqual(beforeAnswer);
    });

    test('every month has the value Balance history shows', async () => {
      addEveryKindOfAccount();
      const accounts = listed();
      expect(accounts.length).toBeGreaterThan(7);
      for (const selected of [CURRENT, { year: 2024, month: 4 }, { year: 2024, month: 2 }]) {
        const isCurrent = selected === CURRENT;
        const monthEnds = await service.getMonthEnds(accounts, fixture.workspaceId, {
          last: selected,
          isCurrent,
          timeZone: ZONE,
        });
        for (const account of accounts) {
          const { months } = await service.getMonths(account.id, fixture.workspaceId, {
            selected,
            current: CURRENT,
            timeZone: ZONE,
          });
          const shown = months
            .filter((month) => monthKey(month) <= monthKey(selected))
            .map((month) => month.end.toNumber());
          const values = monthEnds.get(account.id)!.values.map(Number);
          expect({
            name: account.name,
            values: values.slice(-shown.length || values.length),
          }).toEqual({
            name: account.name,
            values: shown,
          });
        }
      }
    });

    test('the line starts when the account opened and ends at the balance now', async () => {
      const cash = fixture.addAccount({
        name: 'Opened in April',
        type: 'cash',
        balance: '70',
        openedAt: '2024-04-10',
      });
      fixture.memory.db
        .update(schema.accounts)
        .set({ balance: '95' })
        .where(eq(schema.accounts.id, cash))
        .run();
      const monthEnds = await service.getMonthEnds(listed(), fixture.workspaceId, {
        last: CURRENT,
        isCurrent: true,
        timeZone: ZONE,
      });
      expect(monthEnds.get(cash)).toEqual({ lastMonth: CURRENT, values: ['70', '70', '95'] });
    });

    test('leaves out accounts of another workspace', async () => {
      const other = createFinanceFixture('ws-other', fixture.memory);
      const theirs = other.addAccount({ name: 'Bank', type: 'bank_account', balance: '5' });
      const mine = fixture.addAccount({ name: 'Bank', type: 'bank_account', balance: '7' });
      const monthEnds = await service.getMonthEnds(listed(), fixture.workspaceId, {
        last: CURRENT,
        isCurrent: true,
        timeZone: ZONE,
      });
      expect(monthEnds.has(mine)).toBe(true);
      expect(monthEnds.has(theirs)).toBe(false);
    });
  });

  test('refuses an account of another workspace', async () => {
    const other = createFinanceFixture('ws-other', fixture.memory);
    const bank = other.addAccount({ name: 'Bank', type: 'bank_account', balance: '1' });
    await expect(monthsOf(bank)).rejects.toMatchObject({
      code: ServiceErrorCode.ACCOUNT_NOT_FOUND,
    });
  });
});
