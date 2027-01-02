import { addMonths, monthOfDate } from '@/lib/finance/months';
import type { RecurringTemplate } from '@/lib/types/recurring';
import type { PaymentOutlook, PaymentSchedule } from './next-payment';

type TemplateStatus = RecurringTemplate['status'];

const LONG_DATE = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' });

export function longDate(isoDate: string): string {
  return LONG_DATE.format(new Date(`${isoDate}T00:00:00Z`));
}

const STOPPED: Record<Exclude<TemplateStatus, 'active'>, string> = {
  paused: 'Paused',
  completed: 'Ended',
  cancelled: 'Cancelled',
};

export function nextPaymentLabel(
  status: TemplateStatus,
  next: string | null,
  today: string
): string {
  if (status !== 'active') return STOPPED[status];
  if (next === null) return 'Ended';
  return next < today ? `Overdue since ${longDate(next)}` : `Next due ${longDate(next)}`;
}

const payments = (count: number) => (count === 1 ? '1 payment' : `${count} payments`);

function overdueSentence({ overdue, firstOverdue }: PaymentOutlook): string[] {
  if (firstOverdue === null) return [];
  return overdue === 1
    ? [`1 payment is already due, from ${longDate(firstOverdue)}.`]
    : [`${overdue} payments are already due, the first from ${longDate(firstOverdue)}.`];
}

function endSentence(schedule: PaymentSchedule, { next, last, remaining }: PaymentOutlook) {
  if (last && remaining) {
    return last === next || next === null
      ? `${payments(remaining)} to go.`
      : `Last: ${longDate(last)}. ${payments(remaining)} to go.`;
  }
  return schedule.end_date
    ? `Until ${longDate(schedule.end_date)}.`
    : 'Keeps going until you stop it.';
}

export function outlookSentence(
  status: TemplateStatus,
  schedule: PaymentSchedule,
  outlook: PaymentOutlook
): string {
  if (status === 'paused') return 'Paused. No payments until you resume it.';
  if (status !== 'active') return `${STOPPED[status]}. No more payments.`;
  const next = outlook.next ? `Next: ${longDate(outlook.next)}.` : 'No payments ahead.';
  const end = outlook.next || outlook.overdue ? [endSentence(schedule, outlook)] : [];
  return [...overdueSentence(outlook), next, ...end].join(' ');
}

export function savedMessage(status: TemplateStatus, next: string | null): string {
  if (status === 'active' && next) return `Saved. Next payment ${longDate(next)}.`;
  if (status === 'paused') return 'Saved. It stays paused until you resume it.';
  if (status === 'cancelled') return 'Saved. It stays cancelled.';
  return 'Saved. No payments ahead.';
}

export function isBeyondAYear(next: string | null, today: string): boolean {
  return next === null || next > `${addMonths(monthOfDate(today), 12)}${today.slice(7)}`;
}

export function farPaymentWarning(next: string | null): string {
  return next === null
    ? 'No payments are left ahead with this schedule.'
    : `The next payment is ${longDate(next)}, more than 12 months away.`;
}
