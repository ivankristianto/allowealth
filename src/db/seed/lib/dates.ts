import { anchorIso, seedNow } from './run';

export const SEED_TIME_HOUR = 10; // 10 AM to avoid timezone boundary issues

export type SeedMonth = { year: number; month: number };

export function daysAgo(days: number): Date {
  const date = seedNow();
  date.setUTCDate(date.getUTCDate() - days);
  date.setUTCHours(SEED_TIME_HOUR, 0, 0, 0);
  return date;
}

/** A transaction date as the API stores it: midnight UTC on that calendar day. */
export function utcDay(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day));
}

export const isAfterAnchor = (date: Date) => date.toISOString().slice(0, 10) > anchorIso();

export function specificDate(year: number, month: number, day: number): Date | null {
  const date = utcDay(year, month, day);
  return isAfterAnchor(date) ? null : date;
}

export function getTrailingMonths(count: number): SeedMonth[] {
  const now = seedNow();
  const months: SeedMonth[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    months.push({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 });
  }
  return months;
}

export function maxDayForMonth(year: number, month: number): number {
  const now = seedNow();
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (year === now.getUTCFullYear() && month === now.getUTCMonth() + 1) {
    return Math.min(now.getUTCDate(), daysInMonth);
  }
  return daysInMonth;
}

export function anchorMonthDay(months: number, day: number): string {
  const now = seedNow();
  const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + months, 1));
  const lastDay = new Date(
    Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)
  ).getUTCDate();
  first.setUTCDate(Math.min(day, lastDay));
  return first.toISOString().slice(0, 10);
}
