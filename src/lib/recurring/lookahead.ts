import { addMonths, lastDayOfMonth, monthOfDate, monthRange } from '@/lib/finance/months';

export const RECURRING_LOOKAHEAD_MONTHS = 6;

export function upcomingMonths(currentMonth: string): string[] {
  return monthRange(
    addMonths(currentMonth, 1),
    addMonths(currentMonth, RECURRING_LOOKAHEAD_MONTHS)
  );
}

export function occurrenceLookaheadEnd(todayIso: string): string {
  return lastDayOfMonth(addMonths(monthOfDate(todayIso), RECURRING_LOOKAHEAD_MONTHS));
}

export function openBillsCarryMonth(currentMonth: string): string {
  return addMonths(currentMonth, -1);
}
