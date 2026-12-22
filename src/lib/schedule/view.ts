/**
 * Display helpers for the schedule pages. Server-rendered components call these with the
 * decimal strings the service returns; `Number()` here is for display only.
 */
import { CURRENCY_META, type Currency } from '@/lib/constants/currency';
import { SCHEDULE_FREQUENCY_LABELS } from '@/lib/constants/schedule';
import type { ScheduleCell, ScheduleHolding, ScheduleYearResponse } from '@/lib/contracts/schedule';
import { formatExactCurrency } from '@/lib/formatting/currency';

const SHORT_MONTH = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });
const LONG_MONTH = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const DAY = new Intl.DateTimeFormat('en-US', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const THOUSANDS = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });

const monthDate = (month: string) => new Date(`${month}-01T00:00:00Z`);

/** "Apr": the one short form every column, strip and list uses. */
export function shortMonth(month: string): string {
  return SHORT_MONTH.format(monthDate(month));
}

const MONTH_NAME = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' });

/** "April": a month inside a window the reader already knows. */
export function monthName(month: string): string {
  return MONTH_NAME.format(monthDate(month));
}

/** "April 2026" */
export function longMonth(month: string): string {
  return LONG_MONTH.format(monthDate(month));
}

const DAY_MONTH = new Intl.DateTimeFormat('en-US', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

/** "15 Apr": a date inside the year the page already names. */
export function shortDay(isoDate: string): string {
  const [month, day] = DAY_MONTH.format(new Date(`${isoDate}T00:00:00Z`)).split(' ');
  return `${day} ${month}`;
}

const SOURCE_LABELS = {
  terms: 'from the schedule terms',
  last_receipt: 'from the day of past receipts',
} as const;

export function dateSourceLabel(source: keyof typeof SOURCE_LABELS): string {
  return SOURCE_LABELS[source];
}

/** "15 Apr 2026" */
export function formatDay(isoDate: string): string {
  const [month, day, year] = DAY.format(new Date(`${isoDate}T00:00:00Z`))
    .replace(',', '')
    .split(' ');
  return `${day} ${month} ${year}`;
}

export interface ScheduleViewState {
  path: string;
  year: number;
  owner: string | null;
  exact: boolean;
  /** Selected month on the phone layout (YYYY-MM). */
  month: string;
}

/**
 * A link to the same page with some of the state changed. The amount format is only named
 * when the link changes it: otherwise the remembered choice applies.
 */
export function scheduleHref(
  state: ScheduleViewState,
  change: Partial<Omit<ScheduleViewState, 'month'>> & { month?: string | null } = {}
): string {
  const next = { ...state, ...change };
  const params = new URLSearchParams();
  params.set('year', String(next.year));
  if (next.owner) params.set('owner', next.owner);
  if (change.exact !== undefined) params.set('amounts', change.exact ? 'exact' : 'thousands');
  // A year change drops the month: the new year picks its own
  if (next.month && change.year === undefined) params.set('m', next.month);
  return `${next.path}?${params.toString()}`;
}

export function ownerFirstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}

const INLINE_OWNER_CHARACTERS = 11;

export function ownerControl(owners: ReadonlyArray<{ name: string }>): 'none' | 'buttons' | 'menu' {
  if (owners.length < 2) return 'none';
  const names = owners.map((owner) => ownerFirstName(owner.name));
  const fitsInline =
    owners.length === 2 &&
    names[0] !== names[1] &&
    names.join('').length <= INLINE_OWNER_CHARACTERS;
  return fitsInline ? 'buttons' : 'menu';
}

/** The month the phone layout opens on: the one asked for, else the current month, else January. */
export function selectedMonth(
  requested: string | null,
  months: readonly string[],
  currentMonth: string
): string {
  if (requested && months.includes(requested)) return requested;
  return months.includes(currentMonth) ? currentMonth : months[0]!;
}

/** Whole thousands of the primary currency, e.g. "16.500" for 16,500,000. */
export function formatThousands(amount: string): string {
  return THOUSANDS.format(Math.round(Number(amount) / 1000));
}

/** An exact amount without its currency symbol, for columns that name the currency once. */
export function formatPlainAmount(amount: string, currency: Currency): string {
  return formatExactCurrency(amount, currency).replace(CURRENCY_META[currency].symbol, '');
}

/** A grid figure in the primary currency: exact digits by default, thousands on request. */
export function formatGridAmount(amount: string, currency: Currency, exact: boolean): string {
  return exact ? formatPlainAmount(amount, currency) : formatThousands(amount);
}

export const CELL_STATE_LABELS: Record<ScheduleCell['basis'], string> = {
  received: 'received',
  missed: 'expected, nothing received',
  scheduled: 'scheduled',
  override: 'scheduled, edited by hand',
  empty: 'no payment',
};

/** "1 linked transaction no longer counts", or an empty string when every link counts. */
export function unmatchedLabel(count: number): string {
  if (count === 0) return '';
  return count === 1
    ? '1 linked transaction no longer counts'
    : `${count} linked transactions no longer count`;
}

/** The full sentence a screen reader hears for one cell. */
export function cellLabel(
  holding: Pick<ScheduleHolding, 'name' | 'owner_name' | 'currency'>,
  cell: ScheduleCell
): string {
  const where = `${holding.name}, ${holding.owner_name}, ${longMonth(cell.month)}`;
  const unmatched =
    cell.unmatched_receipts > 0 ? `, ${unmatchedLabel(cell.unmatched_receipts)}` : '';
  if (!cell.held && cell.amount === null) return `${where}: not held${unmatched}`;
  const flags = `${cell.matures ? ', matures this month' : ''}${unmatched}`;
  if (cell.amount === null) return `${where}: no payment${flags}`;
  if (cell.basis === 'missed') {
    const expected = cell.expected ? formatExactCurrency(cell.expected, holding.currency) : '';
    return `${where}: expected ${expected}, nothing received${flags}`;
  }
  const when = cell.received_date
    ? ` ${formatDay(cell.received_date)}`
    : cell.estimated_date
      ? `, estimated ${formatDay(cell.estimated_date)}`
      : '';
  return `${where}: ${formatExactCurrency(cell.amount, holding.currency)} ${CELL_STATE_LABELS[cell.basis]}${when}${flags}`;
}

/**
 * What a month of the year is: a record, a past month from before the records, or still open.
 * An open month whose payments have all arrived reads as received; one with some, as both.
 */
export function monthPhase(month: {
  closed: boolean;
  before_records?: boolean;
  receipts?: 'all' | 'some' | 'none';
}): 'received' | 'partly_received' | 'before_records' | 'scheduled' {
  if (month.closed || month.receipts === 'all') return 'received';
  if (month.before_records) return 'before_records';
  return month.receipts === 'some' ? 'partly_received' : 'scheduled';
}

export const MONTH_PHASE_LABELS = {
  received: { full: 'Received', short: 'Rec.', words: 'received' },
  partly_received: {
    full: 'Partly received',
    short: 'Part.',
    words: 'received and scheduled',
  },
  before_records: {
    full: 'Before records',
    short: 'Before',
    words: 'scheduled, before records began',
  },
  scheduled: { full: 'Scheduled', short: 'Sched.', words: 'scheduled' },
} as const;

const SHORT_FREQUENCY: Record<ScheduleHolding['frequency'], string> = {
  monthly: 'monthly',
  quarterly: 'quarterly',
  semiannual: 'half-yearly',
  annual: 'yearly',
  at_maturity: 'at maturity',
  manual: 'typed by hand',
};

/** "6.6% · half-yearly", short enough for the name column. */
export function termsSummary(holding: ScheduleHolding): string {
  const frequency = SHORT_FREQUENCY[holding.frequency];
  if (!holding.coupon_rate_pct) return frequency;
  return `${Number(Number(holding.coupon_rate_pct).toFixed(2))}% · ${frequency}`;
}

/** A foreign-currency figure in the grid: exact by default, whole units in the thousands view. */
export function formatForeignAmount(amount: string, currency: Currency, exact: boolean): string {
  return formatExactCurrency(exact ? amount : String(Math.round(Number(amount))), currency);
}

/** How the computed amount came about, for the cell editor. Null when nothing is computed. */
export function computedExplanation(holding: ScheduleHolding, cell: ScheduleCell): string | null {
  if (cell.computed === null || holding.coupon_rate_pct === null) return null;
  const principal = formatExactCurrency(holding.principal, holding.currency);
  const due = cell.payment_dates.map(formatDay).join(' and ');
  const basis =
    holding.instrument_group === 'time_deposit' || holding.frequency === 'at_maturity'
      ? 'by days held over 365'
      : SCHEDULE_FREQUENCY_LABELS[holding.frequency].toLowerCase();
  return `${principal} at ${holding.coupon_rate_pct}% a year, ${basis}, due ${due}`;
}

/** Bar heights for the phone ribbon, 0 to 100, from each month's total. */
export function ribbonHeights(totals: ScheduleYearResponse['totals']): number[] {
  const values = totals.months.map(Number);
  const max = Math.max(...values, 0);
  return values.map((value) =>
    max === 0 || value === 0 ? 0 : Math.max(8, Math.round((value / max) * 100))
  );
}

/** The holding's terms as JSON for the edit form's trigger (`data-schedule-terms`). */
export function holdingTermsJson(holding: ScheduleHolding): string {
  return JSON.stringify({
    account_id: holding.account_id,
    name: holding.name,
    currency: holding.currency,
    instrument_group: holding.instrument_group,
    principal: holding.principal,
    coupon_rate_pct: holding.coupon_rate_pct ?? '',
    frequency: holding.frequency,
    first_payment_date: holding.first_payment_date ?? '',
    purchase_date: holding.purchase_date,
    maturity_date: holding.maturity_date ?? '',
    disposed_on: holding.disposed_on ?? '',
    purchase_price: holding.purchase_price ?? '',
    payout_account_id: holding.payout_account_id ?? '',
    payout_suggestion: holding.payout_suggestion?.id ?? '',
  });
}

// Digit advance of the mono faces (0.6em) at the grid's 13px figure size, in rem
const FIGURE_CHAR_REM = 0.8125 * 0.6;
// One pixel for the band border some month columns carry
const BORDER_REM = 0.0625;

/**
 * The grid's two layers share one cell: the pinned header copy over the table's own header.
 * Only the table scrolls, and only sideways, so the page stays the one vertical scroll.
 */
export const GRID_HEAD_CLASSES =
  'sticky top-[calc(var(--app-header-top)+var(--app-header-measured-h))] isolate z-20 col-start-1 row-start-1 self-start overflow-hidden';
// scroll-mt-12 adds to the page's 7rem scroll padding, so a focused cell clears both pinned headers
export const GRID_SCROLL_CLASSES =
  'isolate col-start-1 row-start-1 overflow-x-auto overflow-y-hidden overscroll-x-contain scroll-pr-32 scroll-pl-(--name-col) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent data-[rail]:[scrollbar-width:none] [&_[data-schedule-cell]]:scroll-mt-12';
// A mouse without a trackpad needs a scrollbar in view, not at the foot of a page-long table.
// scrollbar-color auto lets the drawn ::-webkit-scrollbar style apply, so overlay settings never
// hide it; the thumb colour is important because the global scrollbar rules are unlayered
export const GRID_RAIL_CLASSES =
  'sticky bottom-0 isolate z-20 col-start-1 min-h-3 overflow-x-auto overflow-y-hidden overscroll-x-contain border-t border-edge bg-surface-raised [scrollbar-color:auto] [&::-webkit-scrollbar-thumb]:bg-ink-muted! hover:[&::-webkit-scrollbar-thumb]:bg-ink!';

/** Width of the grid's name column, in rem, by container width: the classes below set the same. */
export const NAME_COLUMN_CLASSES = {
  exact: '[--name-col:11.5rem] @[96rem]:[--name-col:16rem]',
  thousands: '[--name-col:11.5rem] @5xl:[--name-col:18rem] @7xl:[--name-col:20rem]',
} as const;

/**
 * Widths that keep the longest figure on one line in a fixed-layout grid, in rem: the twelve
 * month columns together and the year column. The table adds its name column as rendered.
 */
export function gridWidths(
  monthFigures: readonly string[],
  yearFigures: readonly string[],
  exact: boolean
): { monthsRem: number; yearRem: number } {
  const longest = (figures: readonly string[], floor: number) =>
    Math.max(floor, ...figures.map((figure) => figure.length));
  // Month cells pad 0.5rem a side in exact and 0.25rem in thousands; the year column 0.75 and 0.5
  const monthRem =
    longest(monthFigures, exact ? 10 : 6) * FIGURE_CHAR_REM + (exact ? 1 : 0.5) + BORDER_REM;
  const yearRem =
    longest(yearFigures, exact ? 11 : 7) * FIGURE_CHAR_REM + (exact ? 1.5 : 1) + BORDER_REM;
  return { monthsRem: 12 * monthRem, yearRem };
}
