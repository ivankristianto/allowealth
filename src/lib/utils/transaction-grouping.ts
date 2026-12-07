import type { TransactionOutput } from '@/lib/types/transaction';
import { addDaysISO, getCurrentDateISO } from './date';

export interface DateGroup {
  label: string; // Combined: "Today, 13 February 2026" or "13 February 2026"
  relativeLabel?: string; // "Today" | "Yesterday" | undefined (for older dates)
  fullDate: string; // Always: "13 February 2026"
  dateKey: string;
  transactions: TransactionOutput[];
}

/**
 * Parse a transaction_date (Date object or ISO string) to local date components.
 * Avoids timezone shift by parsing as local date.
 */
function parseLocalDate(dateStr: string | Date): { year: number; month: number; day: number } {
  if (dateStr instanceof Date) {
    return { year: dateStr.getFullYear(), month: dateStr.getMonth(), day: dateStr.getDate() };
  }
  const str = String(dateStr).split('T')[0];
  const [y, m, d] = str.split('-').map(Number);
  return { year: y, month: m - 1, day: d };
}

function toDateKey(year: number, month: number, day: number): string {
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** The `DateGroup.dateKey` a transaction date falls under. */
export function dateKeyOf(date: string | Date): string {
  const { year, month, day } = parseLocalDate(date);
  return toDateKey(year, month, day);
}

export interface DailyTotal {
  total: number;
  count: number;
}

/**
 * Totals per date key from `getDailyTotals()` rows. Sums in cents, since one day can hold
 * several stored timestamps.
 */
export function dailyTotalsByKey(
  rows: Array<{ date: string | Date; total: number; count: number }>
): Record<string, DailyTotal> {
  const byKey = new Map<string, { cents: number; count: number }>();
  for (const row of rows) {
    const key = dateKeyOf(row.date);
    const entry = byKey.get(key) ?? { cents: 0, count: 0 };
    entry.cents += Math.round(row.total * 100);
    entry.count += row.count;
    byKey.set(key, entry);
  }
  return Object.fromEntries(
    [...byKey].map(([key, { cents, count }]) => [key, { total: cents / 100, count }])
  );
}

/** The filtered list's total across every page, in cents so day sums don't drift. */
export function sumDailyTotals(dailyTotals: Record<string, DailyTotal>): number {
  const cents = Object.values(dailyTotals).reduce(
    (sum, day) => sum + Math.round(day.total * 100),
    0
  );
  return cents / 100;
}

function formatDateLabel(
  year: number,
  month: number,
  day: number,
  todayKey: string
): { relative?: string; full: string } {
  const date = new Date(year, month, day);
  const full = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

  const dateKey = toDateKey(year, month, day);

  if (dateKey === todayKey) return { relative: 'Today', full };
  if (dateKey === addDaysISO(todayKey, -1)) return { relative: 'Yesterday', full };

  return { full };
}

/**
 * Group transactions by date, ordered by date descending (most recent first).
 * Preserves original order of transactions within each date group.
 * `todayIso` is the workspace's today; the runtime zone's when omitted.
 */
export function groupTransactionsByDate(
  transactions: TransactionOutput[],
  todayIso: string = getCurrentDateISO()
): DateGroup[] {
  if (transactions.length === 0) return [];

  const groupMap = new Map<
    string,
    { relativeLabel?: string; fullDate: string; transactions: TransactionOutput[] }
  >();
  const dateOrder: string[] = [];

  for (const tx of transactions) {
    const { year, month, day } = parseLocalDate(tx.transaction_date);
    const key = toDateKey(year, month, day);

    if (!groupMap.has(key)) {
      const { relative, full } = formatDateLabel(year, month, day, todayIso);
      groupMap.set(key, { relativeLabel: relative, fullDate: full, transactions: [] });
      dateOrder.push(key);
    }
    groupMap.get(key)!.transactions.push(tx);
  }

  // Sort date keys descending
  dateOrder.sort((a, b) => b.localeCompare(a));

  return dateOrder.map((key) => {
    const group = groupMap.get(key)!;
    return {
      dateKey: key,
      label: group.relativeLabel ? `${group.relativeLabel}, ${group.fullDate}` : group.fullDate,
      relativeLabel: group.relativeLabel,
      fullDate: group.fullDate,
      transactions: group.transactions,
    };
  });
}
