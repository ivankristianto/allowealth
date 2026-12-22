const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

export function isMonthKey(value: string): boolean {
  return MONTH_PATTERN.test(value);
}

/** Months since year 0, so two keys subtract to a month count. */
export function monthIndex(month: string): number {
  if (!isMonthKey(month)) throw new Error(`Invalid month: ${month}`);
  const [year, monthOfYear] = month.split('-').map(Number) as [number, number];
  return year * 12 + (monthOfYear - 1);
}

function fromMonthIndex(index: number): string {
  const year = Math.floor(index / 12);
  const monthOfYear = (index % 12) + 1;
  return `${String(year).padStart(4, '0')}-${String(monthOfYear).padStart(2, '0')}`;
}

export function addMonths(month: string, delta: number): string {
  return fromMonthIndex(monthIndex(month) + delta);
}

export function monthsBetween(from: string, to: string): number {
  return monthIndex(to) - monthIndex(from);
}

/** Every YYYY-MM key from `start` to `end`, both included. */
export function monthRange(start: string, end: string): string[] {
  const count = monthsBetween(start, end) + 1;
  return Array.from({ length: Math.max(count, 0) }, (_, offset) => addMonths(start, offset));
}

export function monthOfDate(isoDate: string): string {
  return isoDate.slice(0, 7);
}

export function firstDayOfMonth(month: string): string {
  return `${month}-01`;
}

export function lastDayOfMonth(month: string): string {
  const [year, monthOfYear] = month.split('-').map(Number) as [number, number];
  const day = new Date(Date.UTC(year, monthOfYear, 0)).getUTCDate();
  return `${month}-${String(day).padStart(2, '0')}`;
}

/** Whole days from `from` to `to` (YYYY-MM-DD), independent of any time zone. */
export function daysBetween(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  return Math.round((end - start) / 86_400_000);
}

export function shiftDate(anchor: string, months: number): string {
  const month = addMonths(monthOfDate(anchor), months);
  const lastDay = lastDayOfMonth(month);
  const wanted = `${month}-${anchor.slice(8, 10)}`;
  return wanted > lastDay ? lastDay : wanted;
}
