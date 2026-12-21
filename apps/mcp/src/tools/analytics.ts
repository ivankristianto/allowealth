import { parse } from 'valibot';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { AVAILABLE_CURRENCIES } from '@/lib/constants/currency';
import {
  fireSummaryRequestSchema,
  listExchangeRatesQuerySchema,
  monthlySummaryRequestSchema,
  netWorthBreakdownRequestSchema,
} from '@/lib/contracts/fire-analytics';
import { limitNetWorthBreakdown } from '@/lib/permissions/account-rows';
import type { ToolContext } from './types.js';

const DECIMALS_NOTE =
  'Amounts, rates and percentages are decimal strings, never numbers. Converted amounts are in the workspace primary currency.';

const dateProperty = (description: string) => ({
  type: 'string',
  pattern: '^\\d{4}-\\d{2}-\\d{2}$',
  description,
});

const monthProperty = (description: string) => ({
  type: 'string',
  pattern: '^\\d{4}-(0[1-9]|1[0-2])$',
  description,
});

const currencyProperty = (description: string) => ({
  type: 'string',
  enum: [...AVAILABLE_CURRENCIES],
  description,
});

export const fireSummaryTool: Tool = {
  name: 'get_fire_summary',
  description: `FIRE summary computed on the server: savings rate, monthly burn, net worth, runway, FIRE numbers, monthly rows, expense categories, allocation, cost basis with unrealized gain and XIRR per investment asset class (investment_performance), installment roll-offs and their totals in and outside net burn. Send both dates or neither; with neither the range is the 12 full months before the current month. Same JSON as GET /api/reports/fire. ${DECIMALS_NOTE}`,
  inputSchema: {
    type: 'object',
    properties: {
      start_date: dateProperty('First day of the range, YYYY-MM-DD.'),
      end_date: dateProperty('Last day of the range, YYYY-MM-DD.'),
    },
  },
};

export const monthlySummaryTool: Tool = {
  name: 'get_monthly_summary',
  description: `Income, gross expense, pass-through, forced savings, net burn and savings rate for each month in a range of at most 120 months, with totals. Transfers never count. Same JSON as GET /api/reports/monthly-summary. ${DECIMALS_NOTE}`,
  inputSchema: {
    type: 'object',
    properties: {
      start_date: dateProperty('First day of the range, YYYY-MM-DD.'),
      end_date: dateProperty('Last day of the range, YYYY-MM-DD.'),
    },
    required: ['start_date', 'end_date'],
  },
};

export const netWorthBreakdownTool: Tool = {
  name: 'get_net_worth_breakdown',
  description: `Current balances grouped by asset class and by currency at the latest exchange rate, with net worth, liquid cash, investable assets, cost basis with unrealized gain and XIRR per investment asset class (investment_performance; gain and XIRR are null while a class holds an account with no recorded contribution or withdrawal) and the accounts whose balance is more than 30 days old. The stale accounts are listed only for a token that also holds accounts:read; without it account_rows_withheld is true. Same JSON as GET /api/reports/net-worth-breakdown. ${DECIMALS_NOTE}`,
  inputSchema: { type: 'object', properties: {} },
};

export const listExchangeRatesTool: Tool = {
  name: 'list_exchange_rates',
  description:
    'Stored monthly exchange rates, newest first, plus the latest rate and the 12-month median for each currency pair. A rate is quote units per 1 base unit, as a decimal string. Same JSON as GET /api/exchange-rates.',
  inputSchema: {
    type: 'object',
    properties: {
      base_currency: currencyProperty('Only rates with this base currency.'),
      quote_currency: currencyProperty('Only rates with this quote currency.'),
      start_month: monthProperty('First month to include, YYYY-MM.'),
      end_month: monthProperty('Last month to include, YYYY-MM.'),
    },
  },
};

function jsonResult(result: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }] };
}

export async function handleGetFireSummary(args: Record<string, unknown>, ctx: ToolContext) {
  const request = parse(fireSummaryRequestSchema, args);
  return jsonResult(await ctx.services.analytics.getFireSummary(ctx.auth.workspaceId, request));
}

export async function handleGetMonthlySummary(args: Record<string, unknown>, ctx: ToolContext) {
  const request = parse(monthlySummaryRequestSchema, args);
  return jsonResult(await ctx.services.analytics.getMonthlySummary(ctx.auth.workspaceId, request));
}

export async function handleGetNetWorthBreakdown(args: Record<string, unknown>, ctx: ToolContext) {
  parse(netWorthBreakdownRequestSchema, args);
  const breakdown = await ctx.services.analytics.getNetWorthBreakdown(ctx.auth.workspaceId);
  return jsonResult(limitNetWorthBreakdown(breakdown, ctx.auth.permissions));
}

export async function handleListExchangeRates(args: Record<string, unknown>, ctx: ToolContext) {
  const query = parse(listExchangeRatesQuerySchema, args);
  return jsonResult(await ctx.services.exchangeRate.list(ctx.auth.workspaceId, query));
}
