import { addMonths, monthOfDate } from '@/lib/finance/months';
import type { RecurringTemplate } from '@/lib/types/recurring';
import { calculateDueDate, shouldGenerateOccurrence } from '@/lib/utils/recurring-dates';
import { occurrenceLookaheadEnd } from './lookahead';

export type PaymentSchedule = Pick<
  RecurringTemplate,
  | 'frequency'
  | 'interval_count'
  | 'day_of_month'
  | 'start_date'
  | 'end_date'
  | 'total_occurrences'
  | 'starting_occurrence_number'
>;

export interface PlannedPayment {
  number: number;
  dueDate: string;
}

export interface PaymentHistory {
  doneOrSkippedNumbers: number[];
  lastDoneOrSkippedDate: string | null;
  openWithOverdue: PlannedPayment[];
}

export interface PaymentOutlook {
  overdue: number;
  firstOverdue: string | null;
  next: string | null;
  last: string | null;
  remaining: number | null;
}

export interface SavedPlan {
  schedule: PaymentSchedule;
  history: PaymentHistory;
  today: string;
}

export interface PaymentPlan extends SavedPlan {
  missedWhilePaused: number;
}

const COUNTED_PAYMENTS = 1200;
const MAX_NUMBERS_CHECKED = 10_000;
const DAY_MS = 86_400_000;

const lastSettled = ({ doneOrSkippedNumbers }: PaymentHistory) => doneOrSkippedNumbers.at(-1);

export function nextNumber(schedule: PaymentSchedule, history: PaymentHistory): number {
  const settled = lastSettled(history);
  return (
    history.openWithOverdue[0]?.number ??
    (settled === undefined ? schedule.starting_occurrence_number : settled + 1)
  );
}

function keepsItsOwnDate({ history, today }: SavedPlan, { number, dueDate }: PlannedPayment) {
  return dueDate < today || number < (lastSettled(history) ?? 0);
}

function firstUnplannedNumber({ schedule, history }: SavedPlan): number {
  const last = Math.max(history.openWithOverdue.at(-1)?.number ?? 0, lastSettled(history) ?? 0);
  return last > 0 ? last + 1 : schedule.starting_occurrence_number;
}

export function openUpcomingNumber(plan: SavedPlan): number | undefined {
  return plan.history.openWithOverdue.find((payment) => !keepsItsOwnDate(plan, payment))?.number;
}

export function upcomingNumber(plan: SavedPlan): number {
  return openUpcomingNumber(plan) ?? firstUnplannedNumber(plan);
}

export function dueDateOfNumber(schedule: PaymentSchedule, number: number): string {
  return calculateDueDate(
    schedule.start_date,
    schedule.day_of_month,
    number - (schedule.starting_occurrence_number || 1),
    schedule.frequency ?? 'monthly',
    schedule.interval_count ?? 1
  );
}

export function startDateFor(
  firstDate: string,
  paymentsBefore: number,
  { frequency, interval_count }: Pick<PaymentSchedule, 'frequency' | 'interval_count'>
): string {
  const steps = paymentsBefore * interval_count;
  if (frequency === 'monthly') return `${addMonths(monthOfDate(firstDate), -steps)}-01`;
  const start = Date.parse(`${firstDate}T00:00:00Z`) - steps * 7 * DAY_MS;
  return new Date(start).toISOString().slice(0, 10);
}

function firstDateFromToday(edited: PaymentSchedule, from: string, step: 0 | 1, today: string) {
  const steps = { ...edited, start_date: from, starting_occurrence_number: 1 };
  let number = 1 + step;
  while (dueDateOfNumber(steps, number) < today) number += 1;
  return dueDateOfNumber(steps, number);
}

function followsLastPayment({ history }: SavedPlan, schedule: PaymentSchedule, previous: string) {
  const last = history.lastDoneOrSkippedDate;
  if (last === null) return false;
  return schedule.frequency === 'weekly'
    ? last === previous
    : monthOfDate(last) === monthOfDate(previous);
}

function isMissed(plan: SavedPlan): boolean {
  const upcoming = upcomingNumber(plan);
  const isOpen = plan.history.openWithOverdue.some(({ number }) => number === upcoming);
  const isNew =
    plan.history.openWithOverdue.length + plan.history.doneOrSkippedNumbers.length === 0;
  return !isNew && !isOpen && dueDateOfNumber(plan.schedule, upcoming) < plan.today;
}

function firstDateOfNewRhythm(plan: SavedPlan, edited: PaymentSchedule): string {
  const { schedule, today } = plan;
  const upcoming = upcomingNumber(plan);
  const planned = dueDateOfNumber(schedule, upcoming);
  if (isMissed(plan)) return firstDateFromToday(edited, planned, 0, today);
  const previous = dueDateOfNumber(schedule, upcoming - 1);
  const isFarAhead = planned > occurrenceLookaheadEnd(today);
  if (isFarAhead && followsLastPayment(plan, schedule, previous)) {
    return firstDateFromToday(edited, previous, 1, today);
  }
  const leavesWeeks = schedule.frequency === 'weekly' && edited.frequency === 'monthly';
  return leavesWeeks && edited.day_of_month < Number(planned.slice(8))
    ? `${addMonths(monthOfDate(planned), 1)}-01`
    : planned;
}

export function editedSchedule(plan: SavedPlan, edit: Partial<PaymentSchedule>): PaymentSchedule {
  const { schedule } = plan;
  const edited = { ...schedule, ...edit };
  const sameRhythm =
    edited.frequency === schedule.frequency && edited.interval_count === schedule.interval_count;
  if ((sameRhythm && !isMissed(plan)) || edit.start_date !== undefined) return edited;
  const paymentsBefore = upcomingNumber(plan) - schedule.starting_occurrence_number;
  return {
    ...edited,
    start_date: startDateFor(firstDateOfNewRhythm(plan, edited), paymentsBefore, edited),
  };
}

export function numberRefusal(
  schedule: PaymentSchedule,
  history: PaymentHistory,
  wanted: number
): string | null {
  const current = nextNumber(schedule, history);
  if (wanted === current) return null;
  const settled = lastSettled(history) ?? 0;
  if (settled > current) {
    return `Payment ${current} is still open and a later one is done. Confirm or skip it first.`;
  }
  const lowest = Math.max(settled, current - schedule.starting_occurrence_number) + 1;
  return wanted < lowest ? `Enter ${lowest} or more. Lower numbers are already used.` : null;
}

function* paymentsFrom(schedule: PaymentSchedule, first: number): Generator<PlannedPayment, void> {
  for (let checked = 0; checked < MAX_NUMBERS_CHECKED; checked += 1) {
    const number = first + checked;
    const dueDate = dueDateOfNumber(schedule, number);
    if (!shouldGenerateOccurrence(schedule, number, dueDate)) return;
    yield { number, dueDate };
  }
}

export function newPayments(schedule: PaymentSchedule): Generator<PlannedPayment, void> {
  return paymentsFrom(schedule, schedule.starting_occurrence_number);
}

function takeUntil(
  payments: Iterable<PlannedPayment>,
  isReached: (payment: PlannedPayment) => boolean
): PlannedPayment[] {
  const taken: PlannedPayment[] = [];
  for (const payment of payments) {
    if (isReached(payment)) break;
    taken.push(payment);
  }
  return taken;
}

function dayBefore(date: string): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10);
}

function countedFromToday(plan: SavedPlan, moving: number[], later: PlannedPayment[]) {
  const { schedule, today } = plan;
  const withoutEnd = { ...schedule, total_occurrences: null, end_date: null };
  const firstNumberAfter = Math.max(firstUnplannedNumber(plan), moving.at(-1)! + 1);
  const dates = later.map(({ dueDate }) => dueDate);
  for (const { dueDate } of paymentsFrom(withoutEnd, firstUnplannedNumber(plan))) {
    if (dates.length > moving.length) break;
    if (dueDate >= today) dates.push(dueDate);
  }
  const dateAfter = dates[moving.length];
  if (dateAfter === undefined) return null;
  const stepsBefore = firstNumberAfter - schedule.starting_occurrence_number;
  return {
    schedule: { ...schedule, start_date: startDateFor(dateAfter, stepsBefore, schedule) },
    upcoming: moving
      .map((number, index) => ({ number, dueDate: dates[index]! }))
      .filter(({ number, dueDate }) => shouldGenerateOccurrence(schedule, number, dueDate)),
  };
}

function uncountedFromToday(
  plan: SavedPlan,
  missed: PlannedPayment[],
  kept: PlannedPayment[],
  later: PlannedPayment[]
) {
  const { schedule, today } = plan;
  if (later.length > 0) return { schedule, upcoming: later };
  for (const payment of paymentsFrom(schedule, firstUnplannedNumber(plan))) {
    if (payment.dueDate >= today) return { schedule, upcoming: [payment] };
  }
  const endedWhilePaused = kept.length > 0 && schedule.end_date !== null;
  return {
    schedule: endedWhilePaused
      ? { ...schedule, end_date: dayBefore(missed[0]!.dueDate) }
      : schedule,
    upcoming: [],
  };
}

export function planAfterPause(plan: SavedPlan, pausedOn: string): PaymentPlan {
  const { schedule, history, today } = plan;
  const unplanned = takeUntil(
    paymentsFrom(schedule, firstUnplannedNumber(plan)),
    ({ dueDate }) => dueDate >= today
  );
  const open = [...history.openWithOverdue, ...unplanned];
  const kept = open.filter(({ dueDate }) => dueDate < pausedOn);
  const missed = open.filter(({ dueDate }) => dueDate >= pausedOn && dueDate < today);
  const later = open.filter(({ dueDate }) => dueDate >= today);
  const unchanged = {
    ...plan,
    history: { ...history, openWithOverdue: [...kept, ...later] },
    missedWhilePaused: 0,
  };
  if (missed.length === 0) return unchanged;
  const moving = [...missed, ...later].map(({ number }) => number).sort((a, b) => a - b);
  const resumed =
    schedule.total_occurrences === null
      ? uncountedFromToday(plan, missed, kept, later)
      : countedFromToday(plan, moving, later);
  if (resumed === null) return unchanged;
  return {
    today,
    schedule: resumed.schedule,
    history: { ...history, openWithOverdue: [...kept, ...resumed.upcoming] },
    missedWhilePaused: missed.length,
  };
}

function onNewDay(dueDate: string, saved: PaymentSchedule, edited: PaymentSchedule): string {
  const wasOnSavedDay = calculateDueDate(dueDate, saved.day_of_month, 0) === dueDate;
  const isMonthly = saved.frequency === 'monthly' && edited.frequency === 'monthly';
  if (!isMonthly || !wasOnSavedDay) return dueDate;
  return calculateDueDate(dueDate, edited.day_of_month, 0);
}

export function* editedPayments(
  plan: SavedPlan,
  edit: Partial<PaymentSchedule>
): Generator<PlannedPayment, void> {
  const { schedule: saved, history, today } = plan;
  const edited = editedSchedule(plan, edit);
  const moved = edited.starting_occurrence_number - saved.starting_occurrence_number;
  const startMoved = edit.start_date !== undefined;

  for (const payment of startMoved ? [] : history.openWithOverdue) {
    const number = payment.number + moved;
    const dueDate = onNewDay(payment.dueDate, saved, edited);
    const stays = keepsItsOwnDate(plan, payment);
    if (stays && shouldGenerateOccurrence(edited, number, dueDate)) yield { number, dueDate };
  }

  const settled = new Set(history.doneOrSkippedNumbers);
  const openDates = new Map(
    history.openWithOverdue.map(({ number, dueDate }) => [number + moved, dueDate])
  );
  const first = startMoved ? nextNumber(saved, history) : upcomingNumber(plan);
  for (const payment of paymentsFrom(edited, first + moved)) {
    const openDate = openDates.get(payment.number);
    const wasThere =
      openDate !== undefined &&
      (startMoved || monthOfDate(openDate) === monthOfDate(payment.dueDate));
    if (settled.has(payment.number) || (payment.dueDate < today && !wasThere)) continue;
    yield payment;
  }
}

export function paymentOutlook(
  payments: Iterable<PlannedPayment>,
  today: string,
  ends: boolean
): PaymentOutlook {
  const outlook: PaymentOutlook = {
    overdue: 0,
    firstOverdue: null,
    next: null,
    last: null,
    remaining: null,
  };
  let counted = 0;
  let last: string | null = null;
  for (const { dueDate } of payments) {
    if (dueDate < today) {
      outlook.overdue += 1;
      outlook.firstOverdue ??= dueDate;
    } else {
      outlook.next ??= dueDate;
      if (!ends || counted > COUNTED_PAYMENTS) return outlook;
    }
    last = dueDate;
    counted += 1;
  }
  return { ...outlook, last, remaining: counted };
}
