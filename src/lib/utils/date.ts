/**
 * Date formatting and validation utilities
 */

import { withSavedTimeZone } from '@/lib/utils/timezone-search';

/**
 * Full month names (January-December), indexed 0-11.
 * Use with 1-based month numbers: `MONTH_NAMES[month - 1]`
 */
export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

/**
 * Abbreviated month names (Jan-Dec), indexed 0-11.
 * Use with 1-based month numbers: `MONTH_NAMES_SHORT[month - 1]`
 */
export const MONTH_NAMES_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

/**
 * Get month name by 1-based month number (1 = January, 12 = December).
 *
 * @param month - Month number (1-12)
 * @param format - 'long' for full name, 'short' for abbreviation (default: 'long')
 * @returns Month name, or fallback string if month is out of range
 *
 * @example
 * getMonthName(1)          // "January"
 * getMonthName(1, 'short') // "Jan"
 * getMonthName(13)         // "Month 13"
 */
export function getMonthName(month: number, format: 'long' | 'short' = 'long'): string {
  const names = format === 'short' ? MONTH_NAMES_SHORT : MONTH_NAMES;
  return names[month - 1] ?? `Month ${month}`;
}

export function shortPeriodLabel(label: string): string {
  if (label.includes(MONTH_SPAN_JOINER)) return label.replace(/ \d{4}/g, '');
  const monthIndex = MONTH_NAMES.findIndex((name) => label.startsWith(`${name} `));
  return monthIndex === -1
    ? label
    : `${MONTH_NAMES_SHORT[monthIndex]}${label.slice(MONTH_NAMES[monthIndex].length)}`;
}

/**
 * Format a date for display
 * @param date - Date to format
 * @param format - Format style ('short', 'long', 'iso', 'relative')
 * @param locale - Locale for formatting (default: 'en-US')
 * @returns Formatted date string
 */
export function formatDate(
  date: Date | string,
  format: 'short' | 'long' | 'iso' | 'relative' = 'short',
  locale: string = 'en-US'
): string {
  const dateObj = typeof date === 'string' ? new Date(date) : date;

  if (isNaN(dateObj.getTime())) {
    return 'Invalid Date';
  }

  switch (format) {
    case 'short':
      return (
        dateObj.toLocaleDateString(locale, {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
        }) ?? dateObj.toLocaleDateString()
      );
    case 'long':
      return (
        dateObj.toLocaleDateString(locale, {
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric',
        }) ?? dateObj.toLocaleDateString()
      );
    case 'iso':
      return dateObj.toISOString().split('T')[0] ?? '';
    case 'relative':
      return formatRelativeDate(dateObj);
    default:
      return dateObj.toLocaleDateString(locale) ?? dateObj.toLocaleDateString();
  }
}

/**
 * Format date as "Month Year" (e.g., "January 2026")
 * @param date - Date to format
 * @param locale - Locale for formatting
 * @returns Formatted month-year string
 */
export function formatMonthYear(date: Date | string, locale: string = 'en-US'): string {
  const dateObj = typeof date === 'string' ? new Date(date) : date;
  return dateObj.toLocaleDateString(locale, {
    year: 'numeric',
    month: 'long',
  });
}

/**
 * Format a report period string for display.
 * Monthly periods like "2026-03" are formatted as "March 2026".
 * Yearly periods like "2026" are returned unchanged.
 */
export function formatPeriodLabel(period: string, locale: string = 'en-US'): string {
  const monthlyPeriodMatch = period.match(/^(\d{4})-(\d{2})$/);
  if (!monthlyPeriodMatch) {
    return period;
  }

  const year = Number(monthlyPeriodMatch[1]);
  const month = Number(monthlyPeriodMatch[2]);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return period;
  }

  return formatMonthYear(new Date(year, month - 1, 1), locale);
}

/**
 * Format a date and time for display
 * @param date - Date to format
 * @param locale - Locale for formatting
 * @returns Formatted date-time string
 */
export function formatDateTime(date: Date | string, locale: string = 'en-US'): string {
  const dateObj = typeof date === 'string' ? new Date(date) : date;
  return dateObj.toLocaleString(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Format relative date (e.g., "2 days ago", "in 3 hours")
 * @param date - Date to format
 * @returns Relative date string
 */
export function formatRelativeDate(date: Date): string {
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffSecs = Math.floor(diffMs / 1000);
  const diffMins = Math.floor(diffSecs / 60);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffSecs < 60) {
    return 'just now';
  } else if (diffMins < 60) {
    return `${diffMins} minute${diffMins !== 1 ? 's' : ''} ago`;
  } else if (diffHours < 24) {
    return `${diffHours} hour${diffHours !== 1 ? 's' : ''} ago`;
  } else if (diffDays < 7) {
    return `${diffDays} day${diffDays !== 1 ? 's' : ''} ago`;
  } else {
    const formatted = formatDate(date, 'short');
    return formatted ?? date.toLocaleDateString();
  }
}

/**
 * Check if a date is in the future
 * @param date - Date to check
 * @returns True if date is in the future
 */
export function isFutureDate(date: Date | string): boolean {
  const dateObj = typeof date === 'string' ? new Date(date) : date;
  return dateObj > new Date();
}

/**
 * Check if a date is in the past
 * @param date - Date to check
 * @returns True if date is in the past
 */
export function isPastDate(date: Date | string): boolean {
  const dateObj = typeof date === 'string' ? new Date(date) : date;
  return dateObj < new Date();
}

/**
 * Check if a date is today
 * @param date - Date to check
 * @returns True if date is today
 */
export function isToday(date: Date | string): boolean {
  const dateObj = typeof date === 'string' ? new Date(date) : date;
  const today = new Date();
  return (
    dateObj.getDate() === today.getDate() &&
    dateObj.getMonth() === today.getMonth() &&
    dateObj.getFullYear() === today.getFullYear()
  );
}

/**
 * Get the start of a date (midnight)
 * @param date - Date
 * @returns New date set to midnight of the given date
 */
export function getStartOfDay(date: Date | string = new Date()): Date {
  const dateObj = typeof date === 'string' ? new Date(date) : date;
  return new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate());
}

/**
 * Get the end of a date (end of day)
 * @param date - Date
 * @returns New date set to end of day of the given date
 */
export function getEndOfDay(date: Date | string = new Date()): Date {
  const dateObj = typeof date === 'string' ? new Date(date) : date;
  return new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate(), 23, 59, 59, 999);
}

/**
 * Get the start of a month
 * @param date - Date
 * @returns New date set to first day of the month at midnight
 */
export function getStartOfMonth(date: Date | string = new Date()): Date {
  const dateObj = typeof date === 'string' ? new Date(date) : date;
  return new Date(dateObj.getFullYear(), dateObj.getMonth(), 1);
}

/**
 * Get the end of a month
 * @param date - Date
 * @returns New date set to last day of the month at end of day
 */
export function getEndOfMonth(date: Date | string = new Date()): Date {
  const dateObj = typeof date === 'string' ? new Date(date) : date;
  return new Date(dateObj.getFullYear(), dateObj.getMonth() + 1, 0, 23, 59, 59, 999);
}

/**
 * Get days between two dates
 * @param startDate - Start date
 * @param endDate - End date
 * @returns Number of days between dates
 */
export function getDaysBetween(startDate: Date | string, endDate: Date | string): number {
  const start = typeof startDate === 'string' ? new Date(startDate) : startDate;
  const end = typeof endDate === 'string' ? new Date(endDate) : endDate;
  const diffMs = end.getTime() - start.getTime();
  return Math.floor(diffMs / (1000 * 60 * 60 * 24));
}

// IANA names only; Intl also accepts raw offsets like "+07:00", which we don't want to store.
const IANA_ZONE_PATTERN = /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)*$/;

/** Returns the canonical IANA name, or null when the value is not a zone Intl knows. */
export function normalizeTimeZone(value: unknown): string | null {
  if (typeof value !== 'string' || !IANA_ZONE_PATTERN.test(value)) return null;
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: value }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

/**
 * Zones for a timezone select: the runtime's list, with `saved` kept under its own spelling.
 * Etc/GMT+7 means UTC-07:00 (POSIX sign), so Etc/ names are left out unless saved.
 */
export function getTimeZoneOptions(saved: string): string[] {
  const zones = Intl.supportedValuesOf('timeZone').filter((zone) => !zone.startsWith('Etc/'));
  // UTC is the app's default; some ICU builds list it only as Etc/UTC
  if (!zones.includes('UTC')) zones.push('UTC');
  return withSavedTimeZone(zones, saved);
}

/** The zone this runtime runs in: the browser's on the client, the process's on the server. */
export function getRuntimeTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

const dayFormatters = new Map<string, Intl.DateTimeFormat>();

function getDayFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = dayFormatters.get(timeZone);
  if (!formatter) {
    // en-CA formats as YYYY-MM-DD
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    dayFormatters.set(timeZone, formatter);
  }
  return formatter;
}

/** Calendar year, month (1-12) and day of `now` as seen in `timeZone` (runtime zone if omitted). */
export function getDatePartsInTimeZone(
  timeZone: string = getRuntimeTimeZone(),
  now: Date = new Date()
): { year: number; month: number; day: number } {
  return getISODateParts(getCurrentDateISO(timeZone, now));
}

export function getISODateParts(date: string): { year: number; month: number; day: number } {
  const [year, month, day] = date.split('-').map(Number);
  return { year, month, day };
}

/** Today as YYYY-MM-DD in `timeZone` (runtime zone if omitted). */
export function getCurrentDateISO(
  timeZone: string = getRuntimeTimeZone(),
  now: Date = new Date()
): string {
  return getDayFormatter(timeZone).format(now);
}

const MINUTE_MS = 60_000;
const WIDEST_ZONE_OFFSET_MS = 15 * 60 * MINUTE_MS;

export function getStartOfDayInTimeZone(dateIso: string, timeZone: string): Date {
  const utcMidnight = Date.parse(`${dateIso}T00:00:00Z`);
  let earlier = (utcMidnight - WIDEST_ZONE_OFFSET_MS) / MINUTE_MS;
  let onOrAfter = (utcMidnight + WIDEST_ZONE_OFFSET_MS) / MINUTE_MS;
  while (onOrAfter - earlier > 1) {
    const middle = Math.floor((earlier + onOrAfter) / 2);
    if (getCurrentDateISO(timeZone, new Date(middle * MINUTE_MS)) < dateIso) earlier = middle;
    else onOrAfter = middle;
  }
  return new Date(onOrAfter * MINUTE_MS);
}

const timeFormatters = new Map<string, Intl.DateTimeFormat>();

function getTimeFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = timeFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    timeFormatters.set(timeZone, formatter);
  }
  return formatter;
}

/** Remaining seconds until midnight in `timeZone`, clamped to [1, 86400]. */
export function secondsUntilEndOfWorkspaceDay(
  timeZone: string = getRuntimeTimeZone(),
  now: Date = new Date()
): number {
  const parts = getTimeFormatter(timeZone).formatToParts(now);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? '0');
  const hour = read('hour') % 24;
  const minute = read('minute');
  const second = read('second');
  const elapsed = hour * 3600 + minute * 60 + second;
  return Math.max(1, Math.min(86_400, 86_400 - elapsed));
}

/**
 * The calendar day in the zone furthest ahead of UTC (UTC+14).
 * A date after it is in the future for every workspace, whatever its zone.
 */
export function getLatestDateISO(now: Date = new Date()): string {
  return getCurrentDateISO('Pacific/Kiritimati', now);
}

/** Shifts a YYYY-MM-DD calendar date by `days`, independent of any zone. */
export function addDaysISO(dateIso: string, days: number): string {
  const date = new Date(`${dateIso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The current month as YYYY-MM in `timeZone` (runtime zone if omitted). */
export function getCurrentMonthISO(
  timeZone: string = getRuntimeTimeZone(),
  now: Date = new Date()
): string {
  return getCurrentDateISO(timeZone, now).slice(0, 7);
}

// ============================================
// Format: "MM-YYYY" (e.g., "01-2026")
// ============================================

const MONTH_KEY_PATTERN = /^(0[1-9]|1[0-2])-(\d{4})$/;
const MONTH_RANGE_SEPARATOR = '_';
const MONTH_SPAN_JOINER = ' to ';

export function parseMonthKey(monthKeyOrRange: string): { start: Date; end: Date } | null {
  const parts = monthKeyOrRange.split(MONTH_RANGE_SEPARATOR);
  const [first, last] = [parts[0], parts.at(-1)!].map((part) => MONTH_KEY_PATTERN.exec(part));
  if (parts.length > 2 || !first || !last) return null;

  const start = new Date(Number(first[2]), Number(first[1]) - 1, 1);
  const end = new Date(Number(last[2]), Number(last[1]), 0, 23, 59, 59, 999);
  return start < end ? { start, end } : null;
}

export function monthRangeKey(firstIsoMonth: string, lastIsoMonth: string): string {
  const [first, last] = [firstIsoMonth, lastIsoMonth].map(
    (month) => `${month.slice(5, 7)}-${month.slice(0, 4)}`
  );
  return first === last ? first : `${first}${MONTH_RANGE_SEPARATOR}${last}`;
}

export function isoMonthSpan(isoMonths: string[]): string {
  return formatMonthKey(monthRangeKey(isoMonths[0], isoMonths.at(-1)!));
}

export function compareMonthKeysNewestFirst(left: string, right: string): number {
  const [a, b] = [parseMonthKey(left), parseMonthKey(right)];
  if (!a || !b) return Number(!a) - Number(!b);
  return b.end.getTime() - a.end.getTime() || a.start.getTime() - b.start.getTime();
}

/**
 * Parse a month key to ISO date strings for API use
 *
 * @param monthKey - Month key in MM-YYYY format
 * @returns Object with startDate and endDate as YYYY-MM-DD strings, or null if invalid
 */
export function parseMonthKeyToISO(
  monthKey: string
): { startDate: string; endDate: string } | null {
  const parsed = parseMonthKey(monthKey);
  if (!parsed) return null;

  const formatDateISO = (d: Date): string => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  return {
    startDate: formatDateISO(parsed.start),
    endDate: formatDateISO(parsed.end),
  };
}

export function formatMonthKey(monthKeyOrRange: string, locale: string = 'en-US'): string {
  const parsed = parseMonthKey(monthKeyOrRange);
  if (!parsed) return monthKeyOrRange;

  const { start, end } = parsed;
  if (createMonthKey(start) !== createMonthKey(end)) {
    const isOneYear = start.getFullYear() === end.getFullYear();
    const first = start.toLocaleDateString(locale, {
      month: 'short',
      year: isOneYear ? undefined : 'numeric',
    });
    return `${first}${MONTH_SPAN_JOINER}${end.toLocaleDateString(locale, { month: 'short', year: 'numeric' })}`;
  }
  return start.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
}

/**
 * Create a month key from a Date object
 *
 * @param date - Date object
 * @returns Month key in MM-YYYY format
 *
 * @example
 * createMonthKey(new Date(2026, 0, 15)) // "01-2026"
 */
export function createMonthKey(date: Date): string {
  return `${String(date.getMonth() + 1).padStart(2, '0')}-${date.getFullYear()}`;
}

/** The current month key (MM-YYYY) in `timeZone` (runtime zone if omitted). */
export function getCurrentMonthKey(
  timeZone: string = getRuntimeTimeZone(),
  now: Date = new Date()
): string {
  const { year, month } = getDatePartsInTimeZone(timeZone, now);
  return `${String(month).padStart(2, '0')}-${year}`;
}

/**
 * Month data structure for available months selector
 */
export interface AvailableMonth {
  key: string; // MM-YYYY format
  label: string; // Human-readable format (e.g., "January 2026")
}

/**
 * Extract available months from an array of items with transaction_date field.
 *
 * Used to build month selector dropdowns for filtering transactions.
 * Returns unique months sorted chronologically (oldest first).
 *
 * @param items - Array of objects with transaction_date property
 * @param locale - Locale for formatting labels (default: 'en-US')
 * @returns Array of available months with keys and labels, sorted chronologically
 *
 * @example
 * const transactions = [
 *   { transaction_date: '2026-01-15' },
 *   { transaction_date: '2026-02-20' },
 *   { transaction_date: '2026-01-05' }
 * ];
 * extractAvailableMonths(transactions);
 * // [
 * //   { key: '01-2026', label: 'January 2026' },
 * //   { key: '02-2026', label: 'February 2026' }
 * // ]
 */
export function extractAvailableMonths<T extends { transaction_date: string | Date }>(
  items: T[],
  locale: string = 'en-US'
): AvailableMonth[] {
  const monthMap = new Map<string, string>();

  items.forEach((item) => {
    const date =
      item.transaction_date instanceof Date
        ? item.transaction_date
        : new Date(item.transaction_date);

    if (isNaN(date.getTime())) return;

    const key = createMonthKey(date);
    if (!monthMap.has(key)) {
      monthMap.set(key, formatMonthKey(key, locale));
    }
  });

  const sortedKeys = Array.from(monthMap.keys()).sort((a, b) => {
    const [monthA, yearA] = a.split('-').map(Number);
    const [monthB, yearB] = b.split('-').map(Number);
    return yearA !== yearB ? yearA - yearB : monthA - monthB;
  });

  return sortedKeys.map((key) => ({
    key,
    label: monthMap.get(key) || key,
  }));
}
