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

/**
 * Gaps first, largest first: a balance updated this month that last month's close plus the
 * transactions up to that update don't explain (`netFlows` holds only those accounts).
 * Then balances last updated more than 30 days ago, the dashboard's high-priority reminder.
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
    const gap = balanceGap(Number.parseFloat(account.balance || '0'), expected);
    if (gap !== 0) {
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
    const { priority, daysSinceUpdate } = calculateAccountPriority(lastUpdated, now);
    if (priority === 'high' && lastUpdated) {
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
