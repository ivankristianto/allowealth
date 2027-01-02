import { beforeEach, describe, expect, it } from 'bun:test';
import { resetCacheManager } from '@/lib/cache';
import { createMemoryDb, seedWorkspaceOwner } from '@/db/test-helpers/memory-db';
import type { MemoryDb } from '@/db/test-helpers/memory-db';
import { TransactionService } from '@/services/transaction.service';
import { dailyTotalsByKey, dateKeyOf } from '@/lib/utils/transaction-grouping';
import {
  FIXTURE_USER,
  FIXTURE_WORKSPACE,
  midMonth,
  seedAccount,
  seedCategory,
  seedTransaction,
} from '@/services/test-helpers/money-fixtures';

describe('TransactionService ledger filter', () => {
  let memory: MemoryDb;
  const day = midMonth();
  const nextDay = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1, 12);
  const range = {
    workspace_id: FIXTURE_WORKSPACE,
    start_date: new Date(day.getFullYear(), day.getMonth(), 1),
    end_date: new Date(day.getFullYear(), day.getMonth() + 1, 0, 23, 59, 59),
    include_deleted: false,
  };

  beforeEach(() => {
    resetCacheManager();
    memory = createMemoryDb();
    seedWorkspaceOwner(memory.raw, FIXTURE_WORKSPACE, FIXTURE_USER);
    const { raw } = memory;
    seedAccount(raw, 'bank');
    seedAccount(raw, 'loan');
    seedAccount(raw, 'other');
    seedCategory(raw, 'food');
    seedCategory(raw, 'salary', 'income');
    seedTransaction(raw, 'pay', {
      amount: '1000',
      accountId: 'bank',
      date: day,
      categoryId: 'salary',
      type: 'income',
    });
    seedTransaction(raw, 'lunch', {
      amount: '25.50',
      accountId: 'bank',
      date: day,
      categoryId: 'food',
    });
    seedTransaction(raw, 'to-loan', {
      amount: '300',
      accountId: 'bank',
      toAccountId: 'loan',
      date: nextDay,
      type: 'transfer',
    });
    seedTransaction(raw, 'refund', {
      amount: '40',
      accountId: 'loan',
      toAccountId: 'bank',
      date: nextDay,
      type: 'transfer',
    });
    seedTransaction(raw, 'elsewhere', {
      amount: '9',
      accountId: 'other',
      date: day,
      categoryId: 'food',
    });
    seedTransaction(raw, 'gone', {
      amount: '99',
      accountId: 'bank',
      date: day,
      categoryId: 'food',
      deleted: true,
    });
  });

  it('lists every row the account pays from or receives a transfer into', async () => {
    const service = new TransactionService(memory.db);
    const filters = { ...range, ledger_account_id: 'bank' };
    const rows = await service.findAll(filters);

    expect(rows.map((row: { id: string }) => row.id).sort()).toEqual([
      'lunch',
      'pay',
      'refund',
      'to-loan',
    ]);
    expect(await service.count(filters)).toBe(4);
  });

  it('narrows a ledger to one type', async () => {
    const rows = await new TransactionService(memory.db).findAll({
      ...range,
      ledger_account_id: 'bank',
      type: 'transfer',
    });
    expect(rows.map((row: { id: string }) => row.id).sort()).toEqual(['refund', 'to-loan']);
  });

  it('excludes uncategorized transfers when filtering a ledger by category', async () => {
    const service = new TransactionService(memory.db);
    const filters = { ...range, ledger_account_id: 'bank', category_ids: ['food'] };

    const rows = await service.findAll(filters);
    expect(rows.map((row) => row.id)).toEqual(['lunch']);
    expect(await service.count(filters)).toBe(1);
  });

  it('searches descriptions in a ledger that also includes uncategorized transfers', async () => {
    memory.raw.run('UPDATE transactions SET description = ? WHERE id = ?', [
      'Lunch receipt',
      'lunch',
    ]);
    memory.raw.run('UPDATE transactions SET description = ? WHERE id = ?', [
      'Loan receipt',
      'to-loan',
    ]);
    const service = new TransactionService(memory.db);
    const filters = { ...range, ledger_account_id: 'bank', search: 'receipt' };

    const rows = await service.findAll(filters);
    expect(rows.map((row) => row.id).sort()).toEqual(['lunch', 'to-loan']);
    expect(await service.count(filters)).toBe(2);
  });

  it('nets each day from the account side: income and transfers in up, the rest down', async () => {
    const rows = await new TransactionService(memory.db).getLedgerDailyTotals({
      ...range,
      ledger_account_id: 'bank',
    });
    const totals = dailyTotalsByKey(rows);

    expect(totals[dateKeyOf(day)]).toEqual({ total: 974.5, count: 2 });
    expect(totals[dateKeyOf(nextDay)]).toEqual({ total: -260, count: 2 });
  });

  it('nets the same transfer the other way from the receiving account', async () => {
    const rows = await new TransactionService(memory.db).getLedgerDailyTotals({
      ...range,
      ledger_account_id: 'loan',
    });
    expect(dailyTotalsByKey(rows)).toEqual({ [dateKeyOf(nextDay)]: { total: 260, count: 2 } });
  });
});

describe('TransactionService.getAccountNetFlows', () => {
  let memory: MemoryDb;
  const day = midMonth();
  const start = new Date(day.getFullYear(), day.getMonth(), 1);
  const end = new Date(day.getFullYear(), day.getMonth() + 1, 0, 23, 59, 59);

  beforeEach(() => {
    resetCacheManager();
    memory = createMemoryDb();
    seedWorkspaceOwner(memory.raw, FIXTURE_WORKSPACE, FIXTURE_USER);
    const { raw } = memory;
    seedAccount(raw, 'bank');
    seedAccount(raw, 'card');
    seedAccount(raw, 'idle');
    seedCategory(raw, 'food');
    seedCategory(raw, 'salary', 'income');
    seedTransaction(raw, 'pay', {
      amount: '1000',
      accountId: 'bank',
      date: day,
      categoryId: 'salary',
      type: 'income',
    });
    seedTransaction(raw, 'lunch', {
      amount: '25.50',
      accountId: 'card',
      date: day,
      categoryId: 'food',
    });
    seedTransaction(raw, 'payoff', {
      amount: '300',
      accountId: 'bank',
      toAccountId: 'card',
      date: day,
      type: 'transfer',
    });
    seedTransaction(raw, 'gone', {
      amount: '99',
      accountId: 'bank',
      date: day,
      categoryId: 'food',
      deleted: true,
    });
  });

  it('nets each account up to its own cutoff, and leaves out accounts with no transactions', async () => {
    const later = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 3, 12);
    seedTransaction(memory.raw, 'after', {
      amount: '50',
      accountId: 'bank',
      date: later,
      categoryId: 'food',
    });
    const flows = await new TransactionService(memory.db).getAccountNetFlows(
      FIXTURE_WORKSPACE,
      new Map([
        ['bank', day],
        ['card', end],
        ['idle', end],
      ]),
      start,
      end
    );
    // bank stops before the later expense but still counts as active; idle had nothing this month
    expect(Object.fromEntries(flows)).toEqual({ bank: 700, card: 274.5 });
  });

  it('counts an account whose only transactions come after its update as active, with nothing to net', async () => {
    const before = new Date(day.getFullYear(), day.getMonth(), 2, 12);
    const flows = await new TransactionService(memory.db).getAccountNetFlows(
      FIXTURE_WORKSPACE,
      new Map([['bank', before]]),
      start,
      end
    );
    expect(Object.fromEntries(flows)).toEqual({ bank: 0 });
  });
});
