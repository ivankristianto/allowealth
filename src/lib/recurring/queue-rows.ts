/** Rows of Recurring's queue: template occurrences and the payments holdings' schedules expect. */
import type { OpenPayment, ReceivedPayment } from '@/lib/contracts/schedule';
import { lastDayOfMonth } from '@/lib/finance/months';
import { shortMonth } from '@/lib/schedule/view';
import type { RecurringOccurrenceOutput } from '@/lib/types/recurring';

export type QueueTiming = 'Overdue' | 'Due today' | 'Scheduled' | 'Received';

interface QueueRowBase {
  /** Where the row sorts: the due date, or the expected date of a payment. */
  sortDate: string;
  timing: QueueTiming;
  /** What the row says about its timing; "Nov not received" for a past scheduled month. */
  timingLabel: string;
  timingClass: string;
}

export type QueueRow =
  | (QueueRowBase & { kind: 'occurrence'; occurrence: RecurringOccurrenceOutput; canAct: boolean })
  | (QueueRowBase & { kind: 'scheduled'; payment: OpenPayment })
  | (QueueRowBase & { kind: 'received'; payment: ReceivedPayment });

const TIMING_CLASS: Record<QueueTiming, string> = {
  Overdue: 'text-danger',
  'Due today': 'text-warning',
  Scheduled: 'text-ink-muted',
  Received: 'text-success',
};

function occurrenceRow(occurrence: RecurringOccurrenceOutput, todayIso: string): QueueRow {
  const isOverdue = occurrence.status === 'pending' && occurrence.due_date < todayIso;
  const isDueToday = occurrence.status === 'pending' && occurrence.due_date === todayIso;
  const timing: QueueTiming = isOverdue ? 'Overdue' : isDueToday ? 'Due today' : 'Scheduled';
  return {
    kind: 'occurrence',
    occurrence,
    sortDate: occurrence.due_date,
    timing,
    timingLabel: timing,
    timingClass: TIMING_CLASS[timing],
    canAct: isOverdue || isDueToday,
  };
}

function scheduledRow(payment: OpenPayment, todayIso: string): QueueRow {
  const expected = payment.estimated_date;
  const timing: QueueTiming =
    payment.state === 'overdue' ? 'Overdue' : expected === todayIso ? 'Due today' : 'Scheduled';
  const timingLabel =
    payment.state === 'overdue'
      ? `${shortMonth(payment.month)} not received`
      : payment.state === 'upcoming'
        ? 'Upcoming'
        : timing === 'Due today'
          ? 'Due today'
          : // The month is still open, so a passed expected day is late, not overdue
            expected !== null && expected < todayIso
            ? 'Not in yet'
            : 'Expected';
  return {
    kind: 'scheduled',
    payment,
    // A payment with no expected day sorts after the dated ones of its month
    sortDate: expected ?? lastDayOfMonth(payment.month),
    timing,
    timingLabel,
    timingClass: TIMING_CLASS[timing],
  };
}

function receivedRow(payment: ReceivedPayment): QueueRow {
  return {
    kind: 'received',
    payment,
    sortDate: payment.received_date,
    timing: 'Received',
    timingLabel: 'Received',
    timingClass: TIMING_CLASS.Received,
  };
}

/** Every kind in one list, by date; occurrences keep their order on a shared day. */
export function buildQueueRows(
  occurrences: RecurringOccurrenceOutput[],
  payments: OpenPayment[],
  todayIso: string,
  received: ReceivedPayment[] = []
): QueueRow[] {
  const rows = [
    ...occurrences.map((occurrence) => occurrenceRow(occurrence, todayIso)),
    ...payments.map((payment) => scheduledRow(payment, todayIso)),
    ...received.map(receivedRow),
  ];
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => a.row.sortDate.localeCompare(b.row.sortDate) || a.index - b.index)
    .map(({ row }) => row);
}

/** Counts by timing, for the strip above the queue. */
export function countQueueTimings(rows: QueueRow[]): Record<QueueTiming, number> {
  const counts: Record<QueueTiming, number> = {
    Overdue: 0,
    'Due today': 0,
    Scheduled: 0,
    Received: 0,
  };
  for (const row of rows) counts[row.timing] += 1;
  return counts;
}
