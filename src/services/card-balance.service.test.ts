import { beforeEach, describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { resetCacheManager } from '@/lib/cache';
import { addMonths, lastDayOfMonth, monthOfDate } from '@/lib/finance/months';
import { AccountService } from './account.service';
import { AnalyticsService } from './analytics.service';
import { TransactionService } from './transaction.service';
import { WorkspaceMetaService } from './workspace-meta.service';
import { createFinanceFixture, type FinanceFixture } from './test-helpers/finance-fixtures';

const utcDay = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe('credit card balance follows the card ledger', () => {
  let fixture: FinanceFixture;
  let accounts: AccountService;
  let transactions: TransactionService;
  let today: string;
  let bank: string;
  let card: string;
  let groceries: string;
  let refunds: string;

  const storedBalance = (id: string) =>
    (
      fixture.memory.raw.query('SELECT balance FROM accounts WHERE id = ?').get(id) as {
        balance: string;
      }
    ).balance;

  const spend = (amount: string, date = today, type: 'expense' | 'income' = 'expense') =>
    transactions.create({
      workspace_id: fixture.workspaceId,
      created_by_user_id: fixture.userId,
      type,
      amount,
      currency: 'IDR',
      category_id: type === 'expense' ? groceries : refunds,
      account_id: card,
      transaction_date: utcDay(date),
    });

  beforeEach(async () => {
    resetCacheManager();
    fixture = createFinanceFixture();
    accounts = new AccountService(fixture.memory.db);
    transactions = new TransactionService(fixture.memory.db);
    today = await new WorkspaceMetaService(fixture.memory.db).getWorkspaceToday(
      fixture.workspaceId
    );
    const monthStart = `${addMonths(monthOfDate(today), -2)}-01`;
    bank = fixture.addAccount({
      name: 'Checking',
      type: 'bank_account',
      balance: '9000000',
      openedAt: monthStart,
    });
    card = fixture.addAccount({
      name: 'Card',
      type: 'credit_card',
      balance: '0',
      openedAt: monthStart,
    });
    groceries = fixture.addCategory({ name: 'Groceries' });
    refunds = fixture.addCategory({ name: 'Refunds', type: 'income' });
  });

  it('raises the balance with each purchase', async () => {
    await spend('250000.50');
    await spend('100000');

    expect(storedBalance(card)).toBe('350000.50');
  });

  it('lowers the balance by a refund', async () => {
    await spend('400000');
    await spend('150000', today, 'income');

    expect(storedBalance(card)).toBe('250000.00');
  });

  it('lowers the balance once when a bank account pays the card', async () => {
    await spend('700000');

    await accounts.transfer(bank, card, '300000', fixture.workspaceId, {
      createdByUserId: fixture.userId,
    });

    expect(storedBalance(card)).toBe('400000.00');
    expect(storedBalance(bank)).toBe('8700000');
    const history = fixture.memory.raw
      .query('SELECT balance FROM account_history WHERE account_id = ? ORDER BY rowid DESC')
      .get(card) as { balance: string };
    expect(history.balance).toBe('400000.00');
  });

  it('raises the balance by a cash advance into a bank account', async () => {
    await accounts.transfer(card, bank, '500000', fixture.workspaceId, {
      createdByUserId: fixture.userId,
    });

    expect(storedBalance(card)).toBe('500000.00');
    expect(storedBalance(bank)).toBe('9500000');
  });

  it('follows edits and deletions of card purchases', async () => {
    const purchase = await spend('200000');
    await transactions.update(purchase!.id, fixture.workspaceId, { amount: '260000' });
    expect(storedBalance(card)).toBe('260000.00');

    await transactions.delete(purchase!.id, fixture.workspaceId);
    expect(storedBalance(card)).toBe('0.00');
  });

  it('shows what was owed at the end of a past month', async () => {
    const lastMonth = addMonths(monthOfDate(today), -1);
    const lastMonthEnd = lastDayOfMonth(lastMonth);
    await spend('120000', `${lastMonth}-01`);
    await spend('80000', lastMonthEnd);
    await spend('50000', today);
    const [year, month] = lastMonth.split('-').map(Number) as [number, number];

    const snapshot = await accounts.getSnapshotForMonth(fixture.workspaceId, year, month);

    expect(snapshot.find((row) => row.id === card)?.snapshot_balance).toBe('200000.00');
    expect(storedBalance(card)).toBe('250000.00');
  });

  it('subtracts the derived card balance from net worth', async () => {
    await spend('1500000');

    const breakdown = await new AnalyticsService(fixture.memory.db).getNetWorthBreakdown(
      fixture.workspaceId
    );

    expect(breakdown.total_debt).toBe('1500000');
    expect(breakdown.net_worth).toBe('7500000');
  });

  it('treats a balance set by hand as the opening point and adds only later purchases', async () => {
    const lastMonth = addMonths(monthOfDate(today), -1);
    await spend('300000', `${lastMonth}-05`);

    await accounts.updateBalance(card, fixture.workspaceId, {
      balance: '320000',
      recorded_at: utcDay(`${lastMonth}-10`),
    });
    expect(storedBalance(card)).toBe('320000');

    await spend('45000', `${lastMonth}-08`);
    await spend('30000', today);

    expect(storedBalance(card)).toBe('350000.00');
  });

  it('recomputes card balances from the ledger when the release migration runs', () => {
    fixture.addTransaction({ type: 'expense', amount: '900000.25', date: today, accountId: card });
    fixture.addTransaction({ type: 'income', amount: '100000', date: today, accountId: card });
    fixture.addTransaction({
      type: 'transfer',
      amount: '200000',
      date: today,
      accountId: bank,
      toAccountId: card,
    });
    fixture.memory.raw.run(`UPDATE accounts SET balance = '999' WHERE id = ?`, [card]);

    fixture.memory.raw.run(
      readFileSync(
        resolve(process.cwd(), 'drizzle/sqlite/0020_card_balance_from_ledger.sql'),
        'utf8'
      )
    );

    expect(storedBalance(card)).toBe('600000.25');
    expect(storedBalance(bank)).toBe('9000000');
  });
});
