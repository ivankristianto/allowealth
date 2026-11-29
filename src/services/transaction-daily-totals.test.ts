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

describe('TransactionService.getDailyTotals', () => {
  let memory: MemoryDb;
  const day = midMonth();
  const nextDay = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1, 12);
  const monthStart = new Date(day.getFullYear(), day.getMonth(), 1);
  const monthEnd = new Date(day.getFullYear(), day.getMonth() + 1, 0, 23, 59, 59);

  beforeEach(() => {
    resetCacheManager();
    memory = createMemoryDb();
    seedWorkspaceOwner(memory.raw, FIXTURE_WORKSPACE, FIXTURE_USER);
    const { raw } = memory;
    seedAccount(raw, 'acc', { currency: 'USD' });
    seedCategory(raw, 'food');
    seedCategory(raw, 'salary', 'income');
    seedTransaction(raw, 'a', { amount: '10.10', accountId: 'acc', date: day, categoryId: 'food' });
    seedTransaction(raw, 'b', { amount: '20.20', accountId: 'acc', date: day, categoryId: 'food' });
    seedTransaction(raw, 'c', { amount: '5', accountId: 'acc', date: nextDay, categoryId: 'food' });
    seedTransaction(raw, 'gone', {
      amount: '99',
      accountId: 'acc',
      date: day,
      categoryId: 'food',
      deleted: true,
    });
    seedTransaction(raw, 'pay', {
      amount: '1000',
      accountId: 'acc',
      date: day,
      categoryId: 'salary',
      type: 'income',
    });
  });

  it('sums each day of one type exactly, past any page boundary, without deleted rows', async () => {
    const rows = await new TransactionService(memory.db).getDailyTotals({
      workspace_id: FIXTURE_WORKSPACE,
      type: 'expense',
      currency: 'USD',
      start_date: monthStart,
      end_date: monthEnd,
      include_deleted: false,
    });
    const totals = dailyTotalsByKey(rows);

    expect(totals[dateKeyOf(day)]).toEqual({ total: 30.3, count: 2 });
    expect(totals[dateKeyOf(nextDay)]).toEqual({ total: 5, count: 1 });
  });

  it('follows the list filters', async () => {
    const rows = await new TransactionService(memory.db).getDailyTotals({
      workspace_id: FIXTURE_WORKSPACE,
      type: 'income',
      currency: 'USD',
      start_date: monthStart,
      end_date: monthEnd,
    });

    expect(dailyTotalsByKey(rows)).toEqual({ [dateKeyOf(day)]: { total: 1000, count: 1 } });
  });
});
