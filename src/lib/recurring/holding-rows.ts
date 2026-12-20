/** Display rows for the scheduled holdings shown in Recurring's Schedules list. */

import type { Currency } from '@/lib/constants/currency';
import { SCHEDULE_FREQUENCY_LABELS } from '@/lib/constants/schedule';
import type { NextHoldingPayment } from '@/lib/contracts/schedule';
import { formatExactCurrency } from '@/lib/formatting/currency';
import { longMonth, shortDay } from '@/lib/schedule/view';

export interface HoldingListRow {
  id: string;
  name: string;
  /** Owner and pays-into account, for the line under the name. */
  details: string;
  amount: string;
  converted: string | null;
  /** Null for a schedule typed by hand: it has no cadence to name. */
  cadence: string | null;
  /** "Next <month>", or "<month> not received" while last month's payment is still open. */
  next: string;
  overdue: boolean;
  href: string;
}

export function holdingListRow(
  payment: NextHoldingPayment,
  primary: Currency,
  showOwner: boolean
): HoldingListRow {
  const paysInto = payment.landing_account
    ? `Pays into ${payment.landing_account.name}`
    : 'Payout account not set';
  const expected = payment.estimated_date ? `, expected ${shortDay(payment.estimated_date)}` : '';
  const params = new URLSearchParams({ year: payment.month.slice(0, 4), m: payment.month });
  return {
    id: payment.account_id,
    name: payment.name,
    details: showOwner ? `${payment.owner_name} · ${paysInto}` : paysInto,
    amount: formatExactCurrency(payment.amount, payment.currency),
    converted: payment.converted === null ? null : formatExactCurrency(payment.converted, primary),
    cadence: payment.frequency === 'manual' ? null : SCHEDULE_FREQUENCY_LABELS[payment.frequency],
    next:
      payment.state === 'overdue'
        ? `${longMonth(payment.month)} not received`
        : `Next ${longMonth(payment.month)}${expected}`,
    overdue: payment.state === 'overdue',
    href: `/schedule?${params.toString()}#schedule-row-${payment.account_id}`,
  };
}
