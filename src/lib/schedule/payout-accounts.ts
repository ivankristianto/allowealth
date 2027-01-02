import type { ScheduleHolding } from '@/lib/contracts/schedule';

export interface PayoutOption {
  id: string;
  name: string;
  currency: string;
}

export interface PayoutGroup {
  label: string;
  accounts: PayoutOption[];
  /** Closed accounts some holding still names; the form shows only the edited holding's own. */
  closed?: boolean;
}

interface AccountRow {
  id: string;
  name: string;
  currency: string;
  type: string;
  account_class: string;
  created_by_user_id: string;
}

// Coupons land in day-to-day accounts far more often than in another investment
const EVERYDAY_TYPES = new Set(['bank_account', 'cash', 'e_wallet']);

/**
 * The "Pays into" choices: open non-debt accounts grouped by owner (by kind when there is one
 * owner), everyday accounts first, then closed accounts a holding still names.
 */
export function groupPayoutAccounts(
  accounts: readonly AccountRow[],
  holdings: readonly Pick<
    ScheduleHolding,
    'payout_account_id' | 'payout_account_name' | 'currency'
  >[],
  owners: ReadonlyArray<{ id: string; name: string }>
): PayoutGroup[] {
  const open = accounts
    .filter((account) => account.account_class !== 'debt')
    .sort(
      (a, b) =>
        Number(EVERYDAY_TYPES.has(b.type)) - Number(EVERYDAY_TYPES.has(a.type)) ||
        a.name.localeCompare(b.name)
    );
  const option = ({ id, name, currency }: AccountRow): PayoutOption => ({ id, name, currency });
  const groups: PayoutGroup[] =
    owners.length > 1
      ? [
          ...owners.map((owner) => ({
            label: owner.name,
            accounts: open.filter((a) => a.created_by_user_id === owner.id).map(option),
          })),
          {
            label: 'Former members',
            accounts: open
              .filter((a) => !owners.some((owner) => owner.id === a.created_by_user_id))
              .map(option),
          },
        ]
      : [
          {
            label: 'Bank and cash',
            accounts: open.filter((a) => EVERYDAY_TYPES.has(a.type)).map(option),
          },
          {
            label: 'Investments and other',
            accounts: open.filter((a) => !EVERYDAY_TYPES.has(a.type)).map(option),
          },
        ];
  const known = new Set(open.map((account) => account.id));
  const closed = new Map<string, PayoutOption>();
  for (const holding of holdings) {
    const id = holding.payout_account_id;
    if (id && !known.has(id) && !closed.has(id)) {
      closed.set(id, {
        id,
        name: holding.payout_account_name ?? 'Account',
        currency: holding.currency,
      });
    }
  }
  if (closed.size > 0)
    groups.push({ label: 'Closed', accounts: [...closed.values()], closed: true });
  return groups.filter((group) => group.accounts.length > 0);
}
