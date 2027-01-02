import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { eq } from 'drizzle-orm';
import * as schema from '@/db/schema/sqlite';
import { resetCacheManager } from '@/lib/cache';
import { DashboardService } from './dashboard.service';
import { createFinanceFixture, type FinanceFixture } from './test-helpers/finance-fixtures';
import { TransactionService } from './transaction.service';
import { UserService } from './user.service';

describe('author name after a profile change', () => {
  let current: FinanceFixture;
  let former: FinanceFixture;
  let unrelated: FinanceFixture;

  beforeEach(() => {
    resetCacheManager();
    current = createFinanceFixture('ws-current');
    former = createFinanceFixture('ws-former', current.memory);
    unrelated = createFinanceFixture('ws-unrelated', current.memory);

    for (const workspace of [current, former, unrelated]) {
      const accountId = workspace.addAccount({
        name: 'Checking',
        type: 'bank_account',
        balance: '100.00',
      });
      workspace.addTransaction({ type: 'expense', amount: '10.00', date: '2025-03-10', accountId });
    }
    current.memory.db
      .update(schema.transactions)
      .set({ created_by_user_id: current.userId })
      .where(eq(schema.transactions.workspace_id, former.workspaceId))
      .run();
  });

  afterEach(() => {
    current.memory.raw.close();
    resetCacheManager();
  });

  async function shownNames({ workspaceId }: FinanceFixture) {
    const { db } = current.memory;
    const [transactions, dashboard] = await Promise.all([
      new TransactionService(db).findAll({ workspace_id: workspaceId }),
      new DashboardService(db).getDashboardData(workspaceId, 3, 2025, 'IDR'),
    ]);
    return [
      ...transactions.map((row) => row.createdBy?.name),
      ...dashboard.recentTransactions.map((row) => row.created_by_user_name),
    ];
  }

  function rename(name: string) {
    return new UserService(current.memory.db).updateProfile(current.userId, { name });
  }

  function addTransactionBehindTheCache(workspace: FinanceFixture) {
    const accountId = workspace.addAccount({
      name: 'Savings',
      type: 'bank_account',
      balance: '100.00',
    });
    workspace.addTransaction({ type: 'expense', amount: '20.00', date: '2025-03-11', accountId });
  }

  it('shows the new name in every workspace that lists the person', async () => {
    expect(await shownNames(current)).toEqual(['Test Owner', 'Test Owner']);
    expect(await shownNames(former)).toEqual(['Test Owner', 'Test Owner']);

    await rename('Renamed Person');

    expect(await shownNames(current)).toEqual(['Renamed Person', 'Renamed Person']);
    expect(await shownNames(former)).toEqual(['Renamed Person', 'Renamed Person']);
  });

  async function expectCacheKept(workspace: FinanceFixture, name: string) {
    const cached = await shownNames(workspace);
    addTransactionBehindTheCache(workspace);

    await rename(name);

    expect(await shownNames(workspace)).toEqual(cached);
  }

  it('keeps the cache of a workspace that does not list the person', () =>
    expectCacheKept(unrelated, 'Renamed Person'));

  it('keeps the cache when the name stays the same', () => expectCacheKept(current, 'Test Owner'));
});
