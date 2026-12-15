/**
 * Dashboard Service
 * =================
 * Provides aggregated dashboard data via getDashboardData(), which fetches
 * all metrics in parallel using optimized private methods:
 * - Total accounts by currency (getAccountsOptimized)
 * - Monthly spending/income/top categories (getTransactionAggregatesOptimized)
 * - Budget health alerts (getBudgetHealthOptimized)
 * - Account update reminders (getAccountsOptimized)
 * - Recent transactions (getRecentTransactionsOptimized)
 *
 * Errors propagate: a failed section fails the whole call, so a transient
 * database error is never cached as a zero balance.
 */

import { type Database, type IDatabase, getActiveSchema } from '@/db';
import { eq, and, gte, lt, desc, sql } from 'drizzle-orm';
import { sumExactMoneyCents } from './base/money-sql';
import type { Currency } from '@/lib/constants/currency';
import { calculateBudgetAlert } from '@/lib/budget/alerts';
import { calculateAccountPriority } from '@/lib/accounts/priority';
import {
  decimalSubtract,
  decimalPercentage,
  decimalSum,
  decimalIsZero,
  decimalMultiply,
} from '@/lib/utils/decimal';
import { getCacheManager, CacheKeys, CacheTags } from '@/lib/cache';
import { type PerfCollector, trackQuery, trackService } from '@/lib/perf';
import { getDatePartsInTimeZone } from '@/lib/utils/date';
import { WorkspaceMetaService } from './workspace-meta.service';

export interface CurrencyAmount {
  currency: Currency;
  amount: string;
}

/**
 * Total accounts grouped by currency
 */
export interface TotalAccounts {
  byCurrency: CurrencyAmount[];
}

/**
 * Total debt grouped by currency
 */
export interface TotalDebt {
  byCurrency: CurrencyAmount[];
}

/**
 * Monthly spending summary
 */
export interface MonthlySpent {
  total: string;
  budgetedTotal: string;
  budget: string;
  percentage: number;
  remaining: string;
}

/**
 * Monthly income summary
 */
export interface MonthlyIncome {
  total: string;
}

/**
 * Top category expense for spending chart
 */
export interface DashboardCategoryExpense {
  category: string;
  percentage: number;
  amount: string;
}

export interface TopCategoryExpense extends DashboardCategoryExpense {
  breakdown?: DashboardCategoryExpense[];
}

/**
 * Budget alert details
 */
export interface BudgetAlert {
  category: string;
  budget: string;
  spent: string;
  percentage: number;
  status: 'warning' | 'exceeded';
  remaining: string;
  overage: string;
}

/**
 * Budget health summary
 */
export interface BudgetHealth {
  alertCount: number;
  status: 'healthy' | 'warning' | 'exceeded';
  alerts: BudgetAlert[];
}

/**
 * Account update reminder
 */
export interface AccountReminder {
  accountId: string;
  accountName: string;
  accountType: string;
  lastUpdated: Date;
  daysSinceUpdate: number;
  priority: 'high' | 'medium' | 'low';
  currentBalance: string;
  currency: string;
}

/**
 * Complete dashboard data
 */
export interface DashboardData {
  totalAccounts: TotalAccounts;
  totalDebt: TotalDebt;
  monthlySpent: MonthlySpent;
  monthlyIncome: MonthlyIncome;
  topCategoryExpenses: TopCategoryExpense[];
  budgetHealth: BudgetHealth;
  accountReminders: AccountReminder[];
  recentTransactions: Array<{
    id: string;
    type: 'expense' | 'income' | 'transfer';
    amount: string;
    currency: Currency;
    description: string | null;
    transactionDate: Date;
    category: {
      id: string;
      name: string;
      type: 'expense' | 'income';
      icon: string;
      color: string;
    } | null;
    account: {
      id: string;
      name: string;
      type: string;
    };
    createdByName?: string;
    hasHistory?: boolean;
  }>;
}

interface DashboardPeriod {
  month: number;
  year: number;
  startDate: Date;
  endDate: Date;
}

/**
 * Dashboard data aggregation service
 */
export class DashboardService {
  private get schema() {
    return getActiveSchema();
  }

  /**
   * Create a new DashboardService with database injection
   * @param db - Database instance (injected for testability)
   */
  private workspaceMetaService: WorkspaceMetaService;

  constructor(private db: IDatabase) {
    this.workspaceMetaService = new WorkspaceMetaService(db);
  }

  /**
   * Get complete dashboard data for a workspace (optimized version)
   *
   * This method is optimized to reduce database round-trips by:
   * 1. Combining account queries (totalAccounts + accountReminders use same data)
   * 2. Running all independent queries in parallel
   * 3. Using single aggregate queries where possible
   * 4. Caching results with 1 hour TTL
   *
   * @param workspaceId - Workspace ID
   * @param month - Month (1-12, default: current month)
   * @param year - Year (default: current year)
   * @param currency - Primary currency (default: IDR)
   * @param perf - Optional performance collector for timing metrics
   * @returns Complete dashboard data
   */
  async getDashboardData(
    workspaceId: string,
    month?: number,
    year?: number,
    currency: Currency = 'IDR',
    perf?: PerfCollector
  ): Promise<DashboardData> {
    return trackService('DashboardService.getDashboardData', perf, async () => {
      let currentMonth = month;
      let currentYear = year;
      if (currentMonth === undefined || currentYear === undefined) {
        const today = getDatePartsInTimeZone(
          await this.workspaceMetaService.getTimezone(workspaceId)
        );
        currentMonth ??= today.month;
        currentYear ??= today.year;
      }

      // Try cache first
      const cache = getCacheManager();
      const cacheKey = CacheKeys.dashboard(workspaceId, currentYear, currentMonth, currency);

      const cached = await cache.get<DashboardData>(cacheKey, perf);
      if (cached?.monthlySpent.budgetedTotal !== undefined) {
        return cached;
      }

      // Cache miss - fetch from database
      // Transaction date inputs store calendar days as UTC timestamps.
      const period: DashboardPeriod = {
        month: currentMonth,
        year: currentYear,
        startDate: new Date(Date.UTC(currentYear, currentMonth - 1, 1)),
        endDate: new Date(Date.UTC(currentYear, currentMonth, 1)),
      };

      // Run all independent queries in parallel (maximum parallelism)
      // Group 1: Account-related (single query handles both totalAccounts and accountReminders)
      // Group 2: Transaction aggregates (budget, spent, income, categories)
      // Group 3: Budget health (budgets + category spending)
      // Group 4: Recent transactions
      const [accountsData, transactionAggregates, budgetHealthData, recentTransactions] =
        await Promise.all([
          // Combined accounts query
          this.getAccountsOptimized(workspaceId, perf),
          // Combined transaction aggregates (budget, spent, income, top categories)
          this.getTransactionAggregatesOptimized(workspaceId, period, currency, perf),
          // Budget health (requires budgets + spending per category)
          this.getBudgetHealthOptimized(workspaceId, period, currency, perf),
          // Recent transactions
          this.getRecentTransactionsOptimized(workspaceId, currency, 10, perf),
        ]);

      const result: DashboardData = {
        totalAccounts: accountsData.totalAccounts,
        totalDebt: accountsData.totalDebt,
        monthlySpent: transactionAggregates.monthlySpent,
        monthlyIncome: transactionAggregates.monthlyIncome,
        topCategoryExpenses: transactionAggregates.topCategoryExpenses,
        budgetHealth: budgetHealthData,
        accountReminders: accountsData.accountReminders,
        recentTransactions,
      };

      // Cache the result
      await cache.set(cacheKey, result, {
        ttl: 3600,
        tags: [CacheTags.workspace(workspaceId)],
      });

      return result;
    });
  }

  /**
   * Optimized accounts query - combines totalAccounts and accountReminders
   * into a single database query
   */
  private async getAccountsOptimized(
    workspaceId: string,
    perf?: PerfCollector
  ): Promise<{
    totalAccounts: TotalAccounts;
    totalDebt: TotalDebt;
    accountReminders: AccountReminder[];
  }> {
    // Single query to get all accounts
    const workspaceAccounts = await trackQuery('DashboardService.getAccounts', perf, async () =>
      this.db.query.accounts.findMany({
        where: and(
          eq(this.schema.accounts.workspace_id, workspaceId),
          sql`${this.schema.accounts.deleted_at} IS NULL`
        ),
      })
    );

    // Group totals by currency dynamically (supports any configured currency code)
    const accountBalancesByCurrency = new Map<Currency, string[]>();
    const debtBalancesByCurrency = new Map<Currency, string[]>();

    for (const account of workspaceAccounts) {
      if (account.account_class === 'debt') {
        const balances = debtBalancesByCurrency.get(account.currency as Currency) || [];
        balances.push(account.balance.replace(/^-/, ''));
        debtBalancesByCurrency.set(account.currency as Currency, balances);
      } else {
        const balances = accountBalancesByCurrency.get(account.currency as Currency) || [];
        balances.push(account.balance);
        accountBalancesByCurrency.set(account.currency as Currency, balances);
      }
    }

    const totalAccountsByCurrency: CurrencyAmount[] = Array.from(accountBalancesByCurrency).map(
      ([currency, balances]) => ({
        currency,
        amount: decimalSum(balances),
      })
    );

    const totalDebtByCurrency: CurrencyAmount[] = Array.from(debtBalancesByCurrency).map(
      ([currency, balances]) => ({
        currency,
        amount: decimalSum(balances),
      })
    );

    // Calculate account reminders from the same data
    const reminders: AccountReminder[] = [];
    for (const account of workspaceAccounts) {
      if (account.status === 'closed') continue;
      const priorityResult = calculateAccountPriority(account.last_updated);
      if (priorityResult.needsUpdate) {
        reminders.push({
          accountId: account.id,
          accountName: account.name,
          accountType: account.type,
          lastUpdated: account.last_updated,
          daysSinceUpdate: priorityResult.daysSinceUpdate,
          priority: priorityResult.priority as 'high' | 'medium' | 'low',
          currentBalance: account.balance,
          currency: account.currency,
        });
      }
    }

    // Sort reminders by priority
    const priorityValue = { high: 3, medium: 2, low: 1 };
    reminders.sort((a, b) => {
      const priorityDiff = priorityValue[b.priority] - priorityValue[a.priority];
      if (priorityDiff !== 0) return priorityDiff;
      return b.daysSinceUpdate - a.daysSinceUpdate;
    });

    return {
      totalAccounts: { byCurrency: totalAccountsByCurrency },
      totalDebt: { byCurrency: totalDebtByCurrency },
      accountReminders: reminders,
    };
  }

  /**
   * Optimized transaction aggregates - combines budget, spent, income,
   * and top category expenses into fewer queries
   */
  private async getTransactionAggregatesOptimized(
    workspaceId: string,
    { month, year, startDate, endDate }: DashboardPeriod,
    currency: Currency,
    perf?: PerfCollector
  ): Promise<{
    monthlySpent: MonthlySpent;
    monthlyIncome: MonthlyIncome;
    topCategoryExpenses: TopCategoryExpense[];
  }> {
    const db = this.db as Database;
    const { budgets, categories, transactions } = this.schema;
    const monthFilter = and(
      eq(transactions.workspace_id, workspaceId),
      eq(transactions.currency, currency),
      gte(transactions.transaction_date, startDate),
      lt(transactions.transaction_date, endDate),
      sql`${transactions.deleted_at} IS NULL`
    );

    const expenseCents = sumExactMoneyCents(transactions.amount);
    const [allocations, incomeResult, expenseRows] = await Promise.all([
      trackQuery('DashboardService.getBudgetTotal', perf, async () =>
        db
          .select({ categoryId: budgets.category_id, amount: budgets.budget_amount })
          .from(budgets)
          .innerJoin(categories, eq(budgets.category_id, categories.id))
          .where(
            and(
              eq(budgets.workspace_id, workspaceId),
              eq(categories.workspace_id, workspaceId),
              eq(budgets.month, month),
              eq(budgets.year, year),
              eq(budgets.currency, currency),
              eq(categories.type, 'expense'),
              eq(categories.is_active, true)
            )
          )
      ),
      trackQuery('DashboardService.getIncome', perf, async () =>
        db
          .select({ cents: sumExactMoneyCents(transactions.amount) })
          .from(transactions)
          .where(and(monthFilter, eq(transactions.type, 'income')))
      ),
      trackQuery('DashboardService.getTopCategories', perf, async () =>
        db
          .select({
            categoryId: categories.id,
            name: categories.name,
            cents: expenseCents,
          })
          .from(transactions)
          .leftJoin(
            categories,
            and(
              eq(transactions.category_id, categories.id),
              eq(categories.workspace_id, workspaceId)
            )
          )
          .where(and(monthFilter, eq(transactions.type, 'expense')))
          .groupBy(categories.id, categories.name)
          .orderBy(desc(sql`CAST(${expenseCents} AS INTEGER)`), categories.name, categories.id)
      ),
    ]);

    const allocatedCategories = new Set(allocations.map(({ categoryId }) => categoryId));
    const budget = decimalSum(allocations.map(({ amount }) => amount));
    const expenses = expenseRows.map(({ categoryId, name, cents }) => ({
      categoryId,
      name,
      total: decimalMultiply(cents, '0.01'),
    }));
    const total = decimalSum(expenses.map(({ total }) => total));
    const budgetedTotal = decimalSum(
      expenses
        .filter(({ categoryId }) => categoryId !== null && allocatedCategories.has(categoryId))
        .map(({ total }) => total)
    );

    return {
      monthlySpent: {
        total,
        budgetedTotal,
        budget,
        percentage: Number(decimalPercentage(total, budget, 1)),
        remaining: decimalSubtract(budget, total),
      },
      monthlyIncome: { total: decimalMultiply(incomeResult[0]?.cents ?? '0', '0.01') },
      topCategoryExpenses: this.processTopCategories(expenses, total),
    };
  }

  /**
   * Optimized budget health - with perf tracking
   */
  private async getBudgetHealthOptimized(
    workspaceId: string,
    { month, year, startDate, endDate }: DashboardPeriod,
    currency: Currency,
    perf?: PerfCollector
  ): Promise<BudgetHealth> {
    // Validate inputs
    if (month < 1 || month > 12) {
      throw new Error(`Invalid month: ${month}. Must be between 1 and 12.`);
    }
    if (year < 2000 || year > 2100) {
      throw new Error(`Invalid year: ${year}. Must be between 2000 and 2100.`);
    }

    // Get all budgets for the month and total spent per category in parallel
    const [monthBudgets, categorySpending] = await Promise.all([
      trackQuery('DashboardService.getBudgets', perf, async () =>
        this.db.query.budgets.findMany({
          where: and(
            eq(this.schema.budgets.workspace_id, workspaceId),
            eq(this.schema.budgets.month, month),
            eq(this.schema.budgets.year, year),
            eq(this.schema.budgets.currency, currency)
          ),
          with: {
            category: true,
          },
        })
      ),
      trackQuery('DashboardService.getCategorySpending', perf, async () =>
        (this.db as any)
          .select({
            category_id: this.schema.transactions.category_id,
            cents: sumExactMoneyCents(this.schema.transactions.amount),
          })
          .from(this.schema.transactions)
          .where(
            and(
              eq(this.schema.transactions.workspace_id, workspaceId),
              eq(this.schema.transactions.type, 'expense'),
              eq(this.schema.transactions.currency, currency),
              gte(this.schema.transactions.transaction_date, startDate),
              lt(this.schema.transactions.transaction_date, endDate),
              sql`${this.schema.transactions.deleted_at} IS NULL`
            )
          )
          .groupBy(this.schema.transactions.category_id)
      ),
    ]);

    // Filter to only active expense categories
    const expenseBudgets = monthBudgets.filter(
      (b: any) => b.category?.type === 'expense' && b.category?.is_active === true
    );

    // Create map of spending by category
    const spendingByCategory = new Map<string, string>();
    for (const spending of categorySpending) {
      spendingByCategory.set(spending.category_id, decimalMultiply(spending.cents, '0.01'));
    }

    // Calculate alerts for each budget
    const alerts: BudgetAlert[] = [];

    for (const budget of expenseBudgets) {
      const budgetAmount = budget.budget_amount;
      const spent = spendingByCategory.get(budget.category_id) || '0';
      const categoryName = budget.category?.name || 'Unknown';

      const alert = calculateBudgetAlert(categoryName, budgetAmount, spent);
      if (alert) {
        alerts.push(alert);
      }
    }

    // Determine overall status
    let status: 'healthy' | 'warning' | 'exceeded' = 'healthy';
    if (alerts.some((a) => a.status === 'exceeded')) {
      status = 'exceeded';
    } else if (alerts.some((a) => a.status === 'warning')) {
      status = 'warning';
    }

    return {
      alertCount: alerts.length,
      status,
      alerts,
    };
  }

  /**
   * Optimized recent transactions - with perf tracking
   */
  private async getRecentTransactionsOptimized(
    workspaceId: string,
    currency: Currency,
    limit: number,
    perf?: PerfCollector
  ): Promise<DashboardData['recentTransactions']> {
    // Validate limit
    if (limit < 1 || limit > 100) {
      throw new Error(`Invalid limit: ${limit}. Must be between 1 and 100.`);
    }

    // Get recent transactions
    const recentTransactions = await trackQuery(
      'DashboardService.getRecentTransactions',
      perf,
      async () =>
        this.db.query.transactions.findMany({
          where: and(
            eq(this.schema.transactions.workspace_id, workspaceId),
            eq(this.schema.transactions.currency, currency),
            sql`${this.schema.transactions.deleted_at} IS NULL`
          ),
          with: {
            category: true,
            account: true,
            createdBy: { columns: { id: true, name: true } },
          },
          // NOTE: Raw SQL names required — Drizzle schema refs resolve incorrectly in relational query extras
          extras: {
            has_history: sql<number>`EXISTS (
                SELECT 1 FROM audit_logs
                WHERE audit_logs.entity_type = 'transaction'
                AND audit_logs.entity_id = transactions.id
                AND audit_logs.workspace_id = transactions.workspace_id
                AND audit_logs.action IN ('update', 'delete')
                LIMIT 1
              )`.as('has_history'),
          },
          orderBy: [
            desc(this.schema.transactions.transaction_date),
            desc(this.schema.transactions.created_at),
          ],
          limit,
        })
    );

    // Map transaction_date to transactionDate for the return type
    return recentTransactions.map((tx) => ({
      id: tx.id,
      type: tx.type,
      amount: tx.amount,
      currency: tx.currency as Currency,
      description: tx.description,
      transactionDate: tx.transaction_date,
      category: tx.category
        ? {
            id: tx.category.id,
            name: tx.category.name,
            type: tx.category.type,
            icon: tx.category.icon,
            color: tx.category.color,
          }
        : null,
      account: {
        id: tx.account.id,
        name: tx.account.name,
        type: tx.account.type,
      },
      createdByName: tx.createdBy?.name,
      hasHistory: !!(tx as any).has_history,
    }));
  }

  private processTopCategories(
    expenses: { name: string | null; total: string }[],
    total: string
  ): TopCategoryExpense[] {
    if (decimalIsZero(total)) return [];

    const asExpense = (category: string, amount: string): DashboardCategoryExpense => ({
      category,
      amount,
      percentage: Number(decimalPercentage(amount, total, 24)),
    });
    const ranked = expenses
      .filter((expense) => !decimalIsZero(expense.total))
      .map((expense) => asExpense(expense.name ?? 'Uncategorized', expense.total));
    const top: TopCategoryExpense[] = ranked.slice(0, 4);
    const breakdown = ranked.slice(4);
    if (breakdown.length > 0) {
      const amount = decimalSum(breakdown.map((row) => row.amount));
      top.push({ ...asExpense('Other', amount), breakdown });
    }
    return top;
  }
}
