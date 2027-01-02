import type { OpenPayment } from '@/lib/contracts/schedule';
import { monthOfDate } from '@/lib/finance/months';
import type { RecurringOccurrenceOutput } from '@/lib/types/recurring';
import {
  buildRecurringMonthlySummary,
  type RecurringMonthlySummary,
} from '@/lib/utils/recurring-summary';
import { cardBillsDueIn, type UpcomingCardBill } from './card-bills';
import { buildQueueRows, type QueueRow } from './queue-rows';

export interface UpcomingMonth {
  month: string;
  rows: QueueRow[];
  summary: RecurringMonthlySummary;
}

export function groupUpcomingByMonth(
  months: string[],
  occurrences: RecurringOccurrenceOutput[],
  payments: OpenPayment[],
  todayIso: string,
  cardBills: UpcomingCardBill[] = []
): UpcomingMonth[] {
  return months.map((month) => {
    const monthOccurrences = occurrences.filter(
      (occurrence) => monthOfDate(occurrence.due_date) === month
    );
    const monthPayments = payments.filter((payment) => payment.month === month);
    const monthBills = cardBillsDueIn(cardBills, month);
    return {
      month,
      rows: buildQueueRows(monthOccurrences, monthPayments, todayIso, monthBills),
      summary: buildRecurringMonthlySummary(monthOccurrences, monthPayments, monthBills),
    };
  });
}
