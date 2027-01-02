/**
 * Display helpers for the schedule pages. Server-rendered components call these with the
 * decimal strings the service returns; `Number()` here is for display only.
 */
import { CURRENCY_META, type Currency } from '@/lib/constants/currency';
import { SCHEDULE_FREQUENCY_LABELS } from '@/lib/constants/schedule';
import type {
  AccountSchedule,
  ScheduleCell,
  ScheduleHolding,
  ScheduleYearResponse,
} from '@/lib/contracts/schedule';
import { daysBetween, monthOfDate, monthsBetween, shiftDate } from '@/lib/finance/months';
import { formatCurrency, formatExactCurrency } from '@/lib/formatting/currency';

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

const SHORT_AMOUNT_CHARACTERS = 6;

export function shortAmount(amount: string, currency: Currency): string {
  const exact = formatPlainAmount(amount, currency);
  return exact.length <= SHORT_AMOUNT_CHARACTERS
    ? exact
    : formatCurrency(amount, currency, { compact: true, symbol: false });
}

/** A grid figure in the primary currency: exact digits by default, thousands on request. */
export function formatGridAmount(amount: string, currency: Currency, exact: boolean): string {
  return exact ? formatPlainAmount(amount, currency) : formatThousands(amount);
}

export const CELL_STATE_LABELS: Record<ScheduleCell['basis'], string> = {
  received: 'received',
  missed: 'expected, nothing received',
  scheduled: 'expected',
  override: 'expected, changed by you',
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
  return `${holding.name}, ${holding.owner_name}, ${monthLabel(holding.currency, cell)}`;
}

export function monthLabel(currency: Currency, cell: ScheduleCell): string {
  const where = longMonth(cell.month);
  const unmatched =
    cell.unmatched_receipts > 0 ? `, ${unmatchedLabel(cell.unmatched_receipts)}` : '';
  if (!cell.held && cell.amount === null) return `${where}: not held${unmatched}`;
  const flags = `${cell.matures ? ', matures this month' : ''}${unmatched}`;
  if (cell.amount === null) return `${where}: no payment${flags}`;
  if (cell.basis === 'missed') {
    const expected = cell.expected ? formatExactCurrency(cell.expected, currency) : '';
    return `${where}: expected ${expected}, nothing received${flags}`;
  }
  const when = cell.received_date
    ? ` ${formatDay(cell.received_date)}`
    : cell.estimated_date
      ? `, estimated ${formatDay(cell.estimated_date)}`
      : '';
  return `${where}: ${formatExactCurrency(cell.amount, currency)} ${CELL_STATE_LABELS[cell.basis]}${when}${flags}`;
}

export type MonthState = ScheduleCell['basis'] | 'not_held';

export const MONTH_STATE_LABELS: Record<MonthState, string> = {
  received: 'Received',
  scheduled: 'Expected',
  override: 'Changed by you',
  missed: 'Nothing received',
  empty: 'No payment',
  not_held: 'Not held',
};

export function monthState(cell: Pick<ScheduleCell, 'held' | 'amount' | 'basis'>): MonthState {
  return !cell.held && cell.amount === null ? 'not_held' : cell.basis;
}

export function monthStateLabel(
  state: MonthState,
  frequency: ScheduleHolding['frequency']
): string {
  return state === 'override' && frequency === 'manual'
    ? 'Entered by you'
    : MONTH_STATE_LABELS[state];
}

const showsBarAmount = (cell: Pick<ScheduleCell, 'held' | 'amount' | 'basis'>) =>
  cell.amount !== null && monthState(cell) !== 'missed';

export function barAmountsFit(
  cells: ReadonlyArray<Pick<ScheduleCell, 'held' | 'amount' | 'basis'>>
): 'always' | 'wide' | 'never' {
  const labelled = cells.flatMap((cell, index) => (showsBarAmount(cell) ? [index] : []));
  const closest = Math.min(...labelled.slice(1).map((month, index) => month - labelled[index]!));
  if (closest <= 1) return 'never';
  return closest === 2 ? 'wide' : 'always';
}

export function monthBarHeights(cells: ReadonlyArray<Pick<ScheduleCell, 'amount'>>): number[] {
  const values = cells.map((cell) => Number(cell.amount ?? 0));
  const max = Math.max(...values, 0);
  return values.map((value) => (max === 0 ? 0 : (value / max) * 100));
}

const plural = (count: number, unit: string) => `${count} ${unit}${count === 1 ? '' : 's'}`;

function timeLeft(today: string, end: string): string {
  let months = monthsBetween(monthOfDate(today), monthOfDate(end));
  if (shiftDate(today, months) > end) months -= 1;
  if (months < 1) return `${plural(daysBetween(today, end), 'day')} left`;
  const years = Math.floor(months / 12);
  const parts = [
    years > 0 && plural(years, 'year'),
    months % 12 > 0 && plural(months % 12, 'month'),
  ];
  return `${parts.filter(Boolean).join(' ')} left`;
}

export function termStatus(
  holding: Pick<ScheduleHolding, 'purchase_date' | 'maturity_date' | 'disposed_on' | 'status'>,
  today: string
): { label: string; percent: number | null } {
  const { purchase_date: bought, maturity_date: matures, disposed_on: sold } = holding;
  const ended = (label: string) => ({ label, percent: null });
  if (sold !== null && (matures === null || sold < matures)) {
    return ended(sold > today ? 'Will be sold' : 'Sold');
  }
  if (matures !== null && matures < today) return ended('Matured');
  if (holding.status === 'closed') return ended('Account closed');
  if (bought > today) return ended('Not started yet');
  if (matures === null) return ended('No end date');
  if (matures === today) return { label: 'Matures today', percent: 100 };
  return {
    label: timeLeft(today, matures),
    percent: Math.floor((daysBetween(bought, today) / daysBetween(bought, matures)) * 100),
  };
}

export function termDates(
  holding: Pick<ScheduleHolding, 'purchase_date' | 'maturity_date' | 'disposed_on'>,
  today: string
): Array<{ label: string; date: string }> {
  const { purchase_date: bought, maturity_date: matures, disposed_on: sold } = holding;
  const dates = [{ label: 'Bought', date: formatDay(bought) }];
  if (sold) dates.push({ label: sold > today ? 'Sale' : 'Sold', date: formatDay(sold) });
  if (matures) {
    const ended = matures < today && (sold === null || sold >= matures);
    dates.push({ label: ended ? 'Matured' : 'Matures', date: formatDay(matures) });
  }
  return dates;
}

export interface HoldingFact {
  label: string;
  value: string;
  note: string;
}

const lastPayment = (holding: ScheduleHolding) =>
  holding.last_receipt_date
    ? `going by the last payment, ${formatDay(holding.last_receipt_date)}`
    : 'going by past payments';

function paysLabel(frequency: ScheduleHolding['frequency']): string {
  if (frequency === 'manual') return 'Amounts you enter';
  if (frequency === 'at_maturity') return 'Once, at the end';
  return SCHEDULE_FREQUENCY_LABELS[frequency];
}

export function paymentFacts(
  holding: ScheduleHolding,
  cell: ScheduleCell | undefined,
  lines: readonly MonthLine[]
): HoldingFact[] {
  const { payment_day: day, payout_account_name: payout, payout_suggestion: learned } = holding;
  const facts: HoldingFact[] = [
    {
      label: 'Pays',
      value: paysLabel(holding.frequency),
      note: holding.first_payment_date ? `first on ${formatDay(holding.first_payment_date)}` : '',
    },
  ];
  if (!payout || !lines.some((line) => line.kind === 'into' && line.strong === payout)) {
    facts.push({
      label: 'Pays into',
      value: payout ?? 'Not set',
      note: !payout && learned ? `payments so far went to ${learned.name}` : '',
    });
  }
  if (!cell?.estimated_date) {
    facts.push({
      label: 'Payment day',
      value: day ? `Around day ${day.day}` : 'Not known yet',
      note: day
        ? day.source === 'last_receipt'
          ? lastPayment(holding)
          : ''
        : 'no payment date saved and no payment linked',
    });
  }
  return facts;
}

export interface MonthLine {
  kind: 'expected' | 'received' | 'into' | 'changed' | 'missed' | 'note' | 'matures';
  before: string;
  strong: string;
  after: string;
}

const line = (kind: MonthLine['kind'], before: string, strong = '', after = ''): MonthLine => ({
  kind,
  before,
  strong,
  after,
});

function arrivalLines(
  holding: ScheduleHolding,
  cell: ScheduleCell,
  landedIn: readonly string[]
): MonthLine[] {
  const money = (amount: string) => formatExactCurrency(amount, holding.currency);
  const into = (accounts: readonly string[]) =>
    accounts.length > 0 ? [line('into', 'Into ', accounts.join(' and '))] : [];
  switch (monthState(cell)) {
    case 'received': {
      const lines = [
        cell.received_date
          ? line('received', 'Received on ', formatDay(cell.received_date))
          : line('received', 'Received'),
        ...into(landedIn),
      ];
      if (cell.expected === null) {
        lines.push(line('note', 'Nothing was expected this month.'));
      } else if (cell.override === null && Number(cell.expected) !== Number(cell.amount)) {
        lines.push(line('note', '', money(cell.expected), ' was expected.'));
      }
      return lines;
    }
    case 'missed':
      return [
        line(
          'missed',
          '',
          money(cell.expected ?? '0'),
          ' was expected. The month counts as zero until you link a payment.'
        ),
      ];
    case 'scheduled':
    case 'override': {
      if (Number(cell.amount) === 0) return [line('expected', 'No payment expected')];
      const source =
        cell.estimated_date_source === 'last_receipt' ? `, ${lastPayment(holding)}` : '';
      const lines = [
        cell.estimated_date
          ? line('expected', 'Expected around ', formatDay(cell.estimated_date), source)
          : line('expected', 'Expected this month'),
      ];
      if (cell.payment_dates.length > 1) {
        const due = cell.payment_dates.map(formatDay).join(' and ');
        lines.push(line('note', `${cell.payment_dates.length} payments, due `, due));
      }
      return [...lines, ...into(holding.payout_account_name ? [holding.payout_account_name] : [])];
    }
    default:
      return [];
  }
}

function changedLines(holding: ScheduleHolding, cell: ScheduleCell): MonthLine[] {
  if (cell.override === null) return [];
  const isShown = cell.basis === 'override';
  if (isShown && holding.frequency === 'manual') return [];
  const entered = formatExactCurrency(cell.override, holding.currency);
  const before = isShown ? 'You changed this amount.' : `You had entered ${entered}.`;
  if (cell.computed === null) return [line('changed', before)];
  const rate = holding.instrument_group === 'time_deposit' ? 'interest' : 'coupon';
  const computed = formatExactCurrency(cell.computed, holding.currency);
  return [line('changed', `${before} By the ${rate} rate it is `, computed, '.')];
}

export function monthLines(
  holding: ScheduleHolding,
  cell: ScheduleCell,
  landedIn: readonly string[],
  today: string
): MonthLine[] {
  const verb = holding.maturity_date && holding.maturity_date < today ? 'ended' : 'ends';
  const matures =
    holding.instrument_group === 'time_deposit'
      ? `The deposit ${verb} this month. The amount placed comes back and is not counted as income.`
      : `The bond ${verb} this month. Its face value comes back and is not counted as income.`;
  return [
    ...arrivalLines(holding, cell, landedIn),
    ...changedLines(holding, cell),
    ...(cell.matures && holding.maturity_date ? [line('matures', matures)] : []),
  ];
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

/** A foreign-currency figure in the grid: exact by default, whole units in the thousands view. */
export function formatForeignAmount(amount: string, currency: Currency, exact: boolean): string {
  return formatExactCurrency(exact ? amount : String(Math.round(Number(amount))), currency);
}

/** Bar heights for the phone ribbon, 0 to 100, from each month's total. */
export function ribbonHeights(totals: ScheduleYearResponse['totals']): number[] {
  const values = totals.months.map(Number);
  const max = Math.max(...values, 0);
  return values.map((value) =>
    max === 0 || value === 0 ? 0 : Math.max(8, Math.round((value / max) * 100))
  );
}

type HoldingTerms = AccountSchedule &
  Pick<ScheduleHolding, 'name' | 'currency' | 'payout_suggestion' | 'money_moved_since'>;

/** The holding's terms as JSON for the edit form's trigger (`data-schedule-terms`). */
export function holdingTermsJson(holding: HoldingTerms, heading?: string): string {
  return JSON.stringify({
    heading,
    money_moved_since: holding.money_moved_since ? 'yes' : '',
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
