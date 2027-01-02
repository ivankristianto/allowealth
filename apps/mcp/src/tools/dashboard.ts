import { maxValue, minValue, number, object, optional, parse, picklist, pipe } from 'valibot';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import type { ToolContext } from './types.js';

const SUPPORTED_CURRENCIES = [
  'IDR',
  'USD',
  'SGD',
  'PHP',
  'EUR',
  'GBP',
  'MYR',
  'THB',
  'JPY',
  'AUD',
  'KRW',
  'INR',
] as const;

export const dashboardSchema = object({
  month: optional(pipe(number(), minValue(1), maxValue(12))),
  year: optional(pipe(number(), minValue(2020), maxValue(2100))),
  currency: optional(picklist(SUPPORTED_CURRENCIES), 'IDR'),
});

export const accountSummarySchema = object({
  currency: optional(picklist(SUPPORTED_CURRENCIES)),
});

export const dashboardTool: Tool = {
  name: 'get_dashboard',
  description:
    'Get a combined financial snapshot: total accounts, monthly income/expenses, budget health, top spending categories, and recent transactions.',
  inputSchema: {
    type: 'object',
    properties: {
      month: { type: 'number', description: 'Month (1-12). Defaults to current month.' },
      year: { type: 'number', description: 'Year. Defaults to current year.' },
      currency: {
        type: 'string',
        enum: [...SUPPORTED_CURRENCIES],
        description: 'Currency. Defaults to IDR.',
      },
    },
  },
};

export const accountSummaryTool: Tool = {
  name: 'get_account_summary',
  description: 'Get account totals grouped by currency and by account type.',
  inputSchema: {
    type: 'object',
    properties: {
      currency: {
        type: 'string',
        enum: [...SUPPORTED_CURRENCIES],
        description: 'Filter by currency',
      },
    },
  },
};

export async function handleGetDashboard(args: Record<string, unknown>, ctx: ToolContext) {
  const { workspaceId } = ctx.auth;
  const input = parse(dashboardSchema, args);

  // "Current month" follows the workspace timezone, not the server's
  const current = await ctx.services.budget.getWorkspaceMonth(workspaceId);
  const month = input.month ?? current.month;
  const year = input.year ?? current.year;

  const data = await ctx.services.dashboard.getDashboardData(
    workspaceId,
    month,
    year,
    input.currency
  );

  const result = {
    month,
    year,
    currency: input.currency,
    total_accounts: data.totalAccounts.byCurrency,
    monthly_income: data.monthlyIncome.total,
    monthly_expenses: {
      total: data.monthlySpent.total,
      budget: data.monthlySpent.budget,
      percentage: data.monthlySpent.percentage,
      remaining: data.monthlySpent.remaining,
    },
    budget_health: {
      status: data.budgetHealth.status,
      alert_count: data.budgetHealth.alertCount,
      alerts: data.budgetHealth.alerts.slice(0, 5).map((a) => ({
        category: a.category,
        percentage: a.percentage,
        status: a.status,
      })),
    },
    top_expenses: data.topCategoryExpenses.map((c) => ({
      category: c.category,
      amount: c.amount,
      percentage: c.percentage,
    })),
    recent_transactions: data.recentTransactions.slice(0, 5).map((t) => ({
      type: t.type,
      amount: t.amount,
      currency: t.currency,
      category: t.category?.name ?? null,
      date:
        t.transaction_date instanceof Date
          ? t.transaction_date.toISOString().split('T')[0]
          : String(t.transaction_date).split('T')[0],
    })),
  };

  return {
    content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }],
  };
}

export async function handleGetAccountSummary(args: Record<string, unknown>, ctx: ToolContext) {
  const { workspaceId } = ctx.auth;
  const input = parse(accountSummarySchema, args);

  const [byCurrency, byType] = await Promise.all([
    ctx.services.account.getTotalByCurrency(workspaceId),
    ctx.services.account.getTotalByType(workspaceId),
  ]);

  const result = {
    by_currency: byCurrency
      .filter((c: any) => !input.currency || c.currency === input.currency)
      .map((c: any) => ({
        currency: c.currency,
        total: c.total,
      })),
    by_type: byType
      .filter((t: any) => !input.currency || t.currency === input.currency)
      .map((t: any) => ({
        type: t.type,
        currency: t.currency,
        total: t.total,
        count: t.count,
      })),
  };

  return {
    content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }],
  };
}
