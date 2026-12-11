import { calculateAccountPriority } from './priority';
import { formatCurrency } from '@/lib/formatting/currency-core';
import { balanceGap, expectedBalance } from '@/lib/utils/account-summary';
import type { AccountClass } from '@/lib/types/account';
import type { Currency } from '@/lib/constants/currency';

/** Something about one account that deserves a look this month. */
export interface GapCheck {
  kind: 'gap';
  accountId: string;
  name: string;
  currency: Currency;
  gap: number;
}
export interface StaleCheck {
  kind: 'stale';
  accountId: string;
  name: string;
  days: number;
}
export type AccountCheck = GapCheck | StaleCheck;

export interface CheckedAccount {
  id: string;
  name: string;
  currency: Currency;
  balance: string;
  account_class: AccountClass;
  last_updated: Date | string | null;
}

/** A gap smaller than this is rounding, interest or fees, not a missing transaction. */
export const GAP_FLOOR: Partial<Record<Currency, number>> & { default: number } = {
  IDR: 50_000,
  default: 5,
};
export const GAP_SHARE_OF_BALANCE = 0.01;

/** Days without a balance update before an account counts as stale. */
export const STALE_AFTER_DAYS: Record<AccountClass, number> = {
  liquid: 30,
  debt: 30,
  // Deposits and investments are checked a few times a year
  non_liquid: 90,
};

/** Whether a gap is worth a look: at least the currency's floor and 1% of the balance. */
export function isNotableGap(gap: number, currency: Currency, balance: number): boolean {
  const floor = Math.max(
    GAP_FLOOR[currency] ?? GAP_FLOOR.default,
    Math.abs(balance) * GAP_SHARE_OF_BALANCE
  );
  return Math.abs(gap) >= floor;
}

/**
 * Gaps first, largest first: a balance updated this month that last month's close plus the
 * transactions up to that update don't explain, by more than the floor. `netFlows` holds only
 * accounts updated this month that have transactions this month; a balance-only account has
 * nothing to check against. Then accounts not updated for longer than their class allows.
 */
export function accountChecks(
  accounts: CheckedAccount[],
  startBalances: Map<string, number>,
  netFlows: Map<string, number>,
  now: Date = new Date()
): AccountCheck[] {
  const gaps: GapCheck[] = [];
  const stale: StaleCheck[] = [];

  for (const account of accounts) {
    // Only balances updated this month have flows to compare; the rest can only be stale
    const net = netFlows.get(account.id);
    const expected =
      net === undefined
        ? null
        : expectedBalance(startBalances.get(account.id) ?? null, net, account.account_class);
    const balance = Number.parseFloat(account.balance || '0');
    const gap = balanceGap(balance, expected);
    if (gap !== 0 && isNotableGap(gap, account.currency, balance)) {
      gaps.push({
        kind: 'gap',
        accountId: account.id,
        name: account.name,
        currency: account.currency,
        gap,
      });
      continue;
    }
    const lastUpdated = account.last_updated ? new Date(account.last_updated) : null;
    const { daysSinceUpdate } = calculateAccountPriority(lastUpdated, now);
    if (lastUpdated && daysSinceUpdate > STALE_AFTER_DAYS[account.account_class]) {
      stale.push({
        kind: 'stale',
        accountId: account.id,
        name: account.name,
        days: daysSinceUpdate,
      });
    }
  }

  gaps.sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap));
  stale.sort((a, b) => b.days - a.days);
  return [...gaps, ...stale];
}

/** One check in words: "Rp500.000 above its transactions" or "Not updated in 47 days". */
export function describeCheck(check: AccountCheck): string {
  if (check.kind === 'stale') return `Not updated in ${check.days} days`;
  const amount = formatCurrency(Math.abs(check.gap), check.currency, { trimZeroFraction: true });
  return `${amount} ${check.gap > 0 ? 'above' : 'below'} its transactions`;
}
