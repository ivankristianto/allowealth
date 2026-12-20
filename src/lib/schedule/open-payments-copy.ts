/** Wording for Recurring's scheduled income, named after the months in the open window. */
import { addMonths } from '@/lib/finance/months';
import type { OpenPaymentsResponse } from '@/lib/contracts/schedule';
import { monthName } from '@/lib/schedule/view';

export interface ScheduledIncomeCopy {
  /** Shown instead of the list when no month in the window is open. */
  empty: string;
  /** Shown above the list when rows exist but none can be recorded yet. */
  nothingYet: string | null;
  /** Count chip label for next month's rows, after the number. */
  upcomingLabel: string;
  /** Shown below the list when next month has rows and something else can be recorded now. */
  upcomingFooter: string | null;
}

export function scheduledIncomeCopy(
  open: Pick<OpenPaymentsResponse, 'current_month' | 'payments'>
): ScheduledIncomeCopy {
  const lastMonth = monthName(addMonths(open.current_month, -1));
  const thisMonth = monthName(open.current_month);
  const nextMonth = monthName(addMonths(open.current_month, 1));
  const recordableNow = open.payments.some((payment) => payment.recordable);
  const hasUpcoming = open.payments.some((payment) => payment.state === 'upcoming');
  const later = `${nextMonth} payments can be recorded once they arrive.`;
  return {
    empty: `No holding payment is waiting from ${lastMonth} to ${nextMonth}.`,
    nothingYet:
      open.payments.length > 0 && !recordableNow
        ? `Nothing to record yet. No payment is waiting for ${thisMonth}; ${later}`
        : null,
    upcomingLabel: `in ${nextMonth}`,
    upcomingFooter: hasUpcoming && recordableNow ? later : null,
  };
}
