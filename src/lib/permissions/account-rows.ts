import type {
  InvestmentPerformanceResponse,
  NetWorthBreakdownResponse,
} from '@/lib/contracts/fire-analytics';
import type { Permission } from './registry';

/**
 * Rows that name an account and its balance need `accounts:read` on top of `analytics:read`.
 * `granted` is the token's permissions, or null for a signed-in session, which sees everything.
 */
export function mayReadAccountRows(granted: readonly Permission[] | null | undefined): boolean {
  return !granted || granted.includes('accounts:read');
}

export function limitNetWorthBreakdown(
  breakdown: NetWorthBreakdownResponse,
  granted: readonly Permission[] | null | undefined
): NetWorthBreakdownResponse {
  if (mayReadAccountRows(granted)) return breakdown;
  return { ...breakdown, stale_accounts: [], account_rows_withheld: true };
}

export function limitInvestmentPerformance(
  performance: InvestmentPerformanceResponse,
  granted: readonly Permission[] | null | undefined
): InvestmentPerformanceResponse {
  if (mayReadAccountRows(granted)) return performance;
  return { ...performance, accounts: [], account_rows_withheld: true };
}
