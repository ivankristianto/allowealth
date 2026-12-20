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

/** "April 2026" */
export function longMonth(month: string): string {
  return LONG_MONTH.format(monthDate(month));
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

/** The full sentence a screen reader hears for one cell. */
export function cellLabel(
  holding: Pick<ScheduleHolding, 'name' | 'owner_name' | 'currency'>,
  cell: ScheduleCell
): string {
  const where = `${holding.name}, ${holding.owner_name}, ${longMonth(cell.month)}`;
  if (!cell.held && cell.amount === null) return `${where}: not held`;
  const flags = cell.matures ? ', matures this month' : '';
  if (cell.amount === null) return `${where}: no payment${flags}`;
  if (cell.basis === 'missed') {
    const expected = cell.expected ? formatExactCurrency(cell.expected, holding.currency) : '';
    return `${where}: expected ${expected}, nothing received${flags}`;
  }
  return `${where}: ${formatExactCurrency(cell.amount, holding.currency)} ${CELL_STATE_LABELS[cell.basis]}${flags}`;
}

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
  });
}
