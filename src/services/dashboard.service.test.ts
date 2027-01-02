/**
 * DashboardService against an in-memory SQLite database. Section failures
 * must reject the whole call and never land in the cache as zeros.
 */

import { describe, it, expect, beforeEach } from 'bun:test';
import { CacheKeys, getCacheManager, resetCacheManager } from '@/lib/cache';
import { createMemoryDb, seedWorkspaceOwner } from '@/db/test-helpers/memory-db';
import type { MemoryDb } from '@/db/test-helpers/memory-db';
import {
  FIXTURE_USER,
  FIXTURE_WORKSPACE,
  midMonth,
  seedAccount,
  seedBudget,
  seedCategory,
  seedTransaction,
} from './test-helpers/money-fixtures';
import { DashboardService } from './dashboard.service';
import { decimalSum } from '@/lib/utils/decimal';

describe('DashboardService', () => {
  let dashboardService: DashboardService;
  let memory: MemoryDb;
  const date = midMonth();
  const month = date.getMonth() + 1;
  const year = date.getFullYear();
  const cacheKey = CacheKeys.dashboard(FIXTURE_WORKSPACE, year, month, 'USD');

  beforeEach(() => {
    resetCacheManager();
    memory = createMemoryDb();
    seedWorkspaceOwner(memory.raw, FIXTURE_WORKSPACE, FIXTURE_USER);
    seedAccount(memory.raw, 'acc', { balance: '1000.50' });
    seedCategory(memory.raw, 'food');
    seedBudget(memory.raw, 'b-food', 'food', date, '100');
    seedTransaction(memory.raw, 'tx-1', {
      amount: '90',
      accountId: 'acc',
      date,
      categoryId: 'food',
    });
    dashboardService = new DashboardService(memory.db);
  });

  describe('getDashboardData', () => {
    it('returns every section from the database', async () => {
      const result = await dashboardService.getDashboardData(FIXTURE_WORKSPACE, month, year, 'USD');

      expect(result.totalAccounts.byCurrency).toEqual([{ currency: 'USD', amount: '1000.5' }]);
      expect(result.monthlySpent.total).toBe('90');
      expect(result.monthlySpent.budget).toBe('100');
      expect(result.monthlySpent.remaining).toBe('10');
      expect(result.monthlySpent.percentage).toBe(90);
      expect(result.budgetHealth.status).toBe('warning');
      expect(result.recentTransactions.map((tx) => tx.id)).toEqual(['tx-1']);
    });

    it('returns the 14 newest transactions', async () => {
      for (let day = 1; day <= 15; day += 1) {
        seedTransaction(memory.raw, `day-${day}`, {
          amount: '1',
          accountId: 'acc',
          date: new Date(Date.UTC(year, month, day)),
          categoryId: 'food',
        });
      }

      const result = await dashboardService.getDashboardData(FIXTURE_WORKSPACE, month, year, 'USD');

      expect(result.recentTransactions.map((tx) => tx.id)).toEqual(
        Array.from({ length: 14 }, (_, index) => `day-${15 - index}`)
      );
    });

    it('gives a recent transfer both of its accounts', async () => {
      seedAccount(memory.raw, 'savings');
      seedTransaction(memory.raw, 'to-savings', {
        amount: '25',
        accountId: 'acc',
        toAccountId: 'savings',
        type: 'transfer',
        date,
      });

      const result = await dashboardService.getDashboardData(FIXTURE_WORKSPACE, month, year, 'USD');
      const transfer = result.recentTransactions.find((tx) => tx.id === 'to-savings');

      expect(transfer?.account.name).toBe('Account acc');
      expect(transfer?.toAccount?.name).toBe('Account savings');
      expect(transfer?.is_recurring).toBe(false);
    });

    it('marks a transaction recorded from a recurring occurrence', async () => {
      memory.raw.run(
        `INSERT INTO recurring_templates (id, workspace_id, created_by_user_id, name, type, amount,
           currency, category_id, account_id, day_of_month, start_date)
         VALUES ('rent', ?, ?, 'Rent', 'expense', '90', 'USD', 'food', 'acc', 15, '2026-01-01')`,
        [FIXTURE_WORKSPACE, FIXTURE_USER]
      );
      memory.raw.run(
        `INSERT INTO recurring_occurrences (id, workspace_id, template_id, due_date,
           occurrence_number, transaction_id)
         VALUES ('rent-1', ?, 'rent', '2026-01-15', 1, 'tx-1')`,
        [FIXTURE_WORKSPACE]
      );

      const result = await dashboardService.getDashboardData(FIXTURE_WORKSPACE, month, year, 'USD');

      expect(result.recentTransactions[0]).toMatchObject({ id: 'tx-1', is_recurring: true });
    });

    it('returns string amounts in every section', async () => {
      const result = await dashboardService.getDashboardData(FIXTURE_WORKSPACE, month, year, 'USD');

      result.totalAccounts.byCurrency.forEach((row) => expect(typeof row.amount).toBe('string'));
      expect(typeof result.monthlySpent.total).toBe('string');
      expect(typeof result.monthlySpent.budget).toBe('string');
      expect(typeof result.monthlySpent.remaining).toBe('string');
      expect(typeof result.monthlyIncome.total).toBe('string');
      result.topCategoryExpenses.forEach((cat) => expect(typeof cat.amount).toBe('string'));
      result.budgetHealth.alerts.forEach((alert) => {
        expect(typeof alert.budget).toBe('string');
        expect(typeof alert.spent).toBe('string');
      });
      result.recentTransactions.forEach((tx) => expect(typeof tx.amount).toBe('string'));
    });

    it('caches a successful result', async () => {
      await dashboardService.getDashboardData(FIXTURE_WORKSPACE, month, year, 'USD');

      expect(await getCacheManager().get(cacheKey)).not.toBeNull();
    });
  });

  describe('account reminders', () => {
    it('skips closed accounts', async () => {
      seedAccount(memory.raw, 'acc-closed', { status: 'closed' });
      const ninetyDaysAgo = Math.floor(Date.now() / 1000) - 90 * 24 * 60 * 60;
      memory.raw.run('UPDATE accounts SET last_updated = ?', [ninetyDaysAgo]);

      const result = await dashboardService.getDashboardData(FIXTURE_WORKSPACE, month, year, 'USD');

      expect(result.accountReminders.map((r) => r.accountId)).toEqual(['acc']);
    });
  });

  describe('section failures', () => {
    for (const table of ['budgets', 'accounts', 'transactions']) {
      it(`rejects and caches nothing when the ${table} query fails`, async () => {
        memory.raw.run('PRAGMA foreign_keys = OFF;');
        memory.raw.run(`DROP TABLE ${table}`);

        await expect(
          dashboardService.getDashboardData(FIXTURE_WORKSPACE, month, year, 'USD')
        ).rejects.toThrow('no such table');

        expect(await getCacheManager().get(cacheKey)).toBeNull();
      });
    }

    it('rejects an invalid month instead of reporting a healthy budget', async () => {
      await expect(
        dashboardService.getDashboardData(FIXTURE_WORKSPACE, 13, year, 'USD')
      ).rejects.toThrow('Invalid month');
    });
  });

  describe('monthly spending scopes', () => {
    it('reconciles exact ranks and Other to all expenses while tracking budgeted spend separately', async () => {
      const ranked = [
        ['housing', '60'],
        ['travel', '30'],
        ['dining', '20'],
        ['health', '10.25'],
        ['utilities', '4.75'],
      ];
      for (const [categoryId, amount] of ranked) {
        seedCategory(memory.raw, categoryId);
        seedTransaction(memory.raw, categoryId, { accountId: 'acc', amount, date, categoryId });
      }
      seedTransaction(memory.raw, 'uncategorized', { accountId: 'acc', amount: '5', date });
      seedTransaction(memory.raw, 'uncategorized-second', { accountId: 'acc', amount: '5', date });
      seedTransaction(memory.raw, 'income', {
        accountId: 'acc',
        amount: '300',
        date,
        type: 'income',
      });
      seedTransaction(memory.raw, 'transfer', {
        accountId: 'acc',
        amount: '800',
        date,
        type: 'transfer',
      });
      seedTransaction(memory.raw, 'deleted', {
        accountId: 'acc',
        amount: '800',
        date,
        deleted: true,
      });
      seedTransaction(memory.raw, 'idr', {
        accountId: 'acc',
        amount: '800',
        date,
        currency: 'IDR',
      });
      seedTransaction(memory.raw, 'last-second', {
        accountId: 'acc',
        amount: '0.25',
        date: new Date(Date.UTC(year, month, 1) - 1000),
      });
      seedTransaction(memory.raw, 'next-month', {
        accountId: 'acc',
        amount: '800',
        date: new Date(Date.UTC(year, month, 1)),
      });
      seedWorkspaceOwner(memory.raw, 'other-workspace', 'other-owner');
      seedTransaction(memory.raw, 'another-household', { accountId: 'acc', amount: '800', date });
      memory.raw.run(
        "UPDATE transactions SET workspace_id = 'other-workspace' WHERE id = 'another-household'"
      );

      const result = await dashboardService.getDashboardData(FIXTURE_WORKSPACE, month, year, 'USD');
      expect(result.monthlySpent).toEqual({
        total: '225.25',
        budgetedTotal: '90',
        budget: '100',
        percentage: 225.3,
        remaining: '-125.25',
      });
      expect(result.monthlyIncome.total).toBe('300');
      const [food, housing, travel, dining, other] = result.topSpending;
      expect([food, housing, travel, dining].map(({ amount }) => amount)).toEqual([
        '90',
        '60',
        '30',
        '20',
      ]);
      expect(other.category).toBe('Other');
      expect(other.amount).toBe('25.25');
      expect(
        result.topCategoryExpenses.map(({ category, percentage }) => [category, percentage])
      ).toEqual([
        ['Category food', 42],
        ['Category housing', 28],
        ['Category travel', 14],
        ['Category dining', 9],
        ['Other', 7],
      ]);
      expect(result.topCategoryExpenses.at(-1)?.amount).toBe('15');
      expect(other.breakdown?.map(({ category, amount }) => [category, amount])).toEqual([
        ['Uncategorized', '10.25'],
        ['Category health', '10.25'],
        ['Category utilities', '4.75'],
      ]);
      expect(decimalSum(result.topSpending.map(({ amount }) => amount))).toBe(
        result.monthlySpent.total
      );
      expect(food.percentage).toBeCloseTo((90 / 225.25) * 100, 8);
      expect(result.topSpending.reduce((sum, row) => sum + row.percentage, 0)).toBeCloseTo(100, 8);
    });

    it('keeps cents and rank order when amounts exceed Number precision', async () => {
      seedCategory(memory.raw, 'first');
      seedCategory(memory.raw, 'second');
      seedTransaction(memory.raw, 'lower', {
        categoryId: 'first',
        accountId: 'acc',
        date,
        amount: '100000000000000.01',
      });
      seedTransaction(memory.raw, 'higher', {
        categoryId: 'second',
        accountId: 'acc',
        date,
        amount: '100000000000000.02',
      });
      seedTransaction(memory.raw, 'large-income', {
        accountId: 'acc',
        date,
        type: 'income',
        amount: '999999999999999.99',
      });

      const result = await dashboardService.getDashboardData(FIXTURE_WORKSPACE, month, year, 'USD');

      expect(result.monthlySpent.total).toBe('200000000000090.03');
      expect(result.topSpending.slice(0, 2).map(({ amount }) => amount)).toEqual([
        '100000000000000.02',
        '100000000000000.01',
      ]);
      expect(result.monthlyIncome.total).toBe('999999999999999.99');
    });

    it('sums a category and income beyond the SQLite integer-cent limit', async () => {
      for (let n = 0; n < 93; n++) {
        const amount = '999999999999999.99';
        seedTransaction(memory.raw, `large-expense-${n}`, {
          accountId: 'acc',
          categoryId: 'food',
          date,
          amount,
        });
        seedTransaction(memory.raw, `large-income-${n}`, {
          accountId: 'acc',
          type: 'income',
          date,
          amount,
        });
      }

      const result = await dashboardService.getDashboardData(FIXTURE_WORKSPACE, month, year, 'USD');
      expect(result.monthlySpent.budgetedTotal).toBe('93000000000000089.07');
      expect(result.topSpending[0]?.amount).toBe('93000000000000089.07');
      expect(result.monthlyIncome.total).toBe('92999999999999999.07');
    });

    it('excludes zero-allocation placeholders from the dashboard subtotal', async () => {
      seedCategory(memory.raw, 'travel');
      seedBudget(memory.raw, 'travel-placeholder', 'travel', date, '0');
      seedTransaction(memory.raw, 'trip', {
        accountId: 'acc',
        categoryId: 'travel',
        amount: '119.49',
        date,
      });
      memory.raw.run("UPDATE budgets SET budget_amount = '1000' WHERE id = 'b-food'");

      const result = await dashboardService.getDashboardData(FIXTURE_WORKSPACE, month, year, 'USD');
      expect(result.monthlySpent.budgetedTotal).toBe('90');
      expect(result.monthlySpent.total).toBe('209.49');
      expect(result.monthlySpent.percentage).toBe(21);
      expect(result.topSpending[0]?.amount).toBe('119.49');
    });

    it('returns no share rows for a month without expenses', async () => {
      memory.raw.run('DELETE FROM transactions');
      const result = await dashboardService.getDashboardData(FIXTURE_WORKSPACE, month, year, 'USD');
      expect(result.topSpending).toEqual([]);
      expect(result.monthlySpent.remaining).toBe('100');
    });

    it('includes uncategorized spending without an allocation or income', async () => {
      memory.raw.run('DELETE FROM budgets');
      memory.raw.run('UPDATE transactions SET category_id = NULL');
      const result = await dashboardService.getDashboardData(FIXTURE_WORKSPACE, month, year, 'USD');
      expect(result.monthlySpent.total).toBe('90');
      expect(result.monthlySpent.budget).toBe('0');
      expect(result.monthlySpent.budgetedTotal).toBe('0');
      expect(result.monthlyIncome.total).toBe('0');
      expect(result.topSpending).toEqual([
        { category: 'Uncategorized', amount: '90', percentage: 100 },
      ]);
      expect(result.topCategoryExpenses).toEqual([]);
    });
  });
});
