import type Decimal from 'decimal.js';
import type { Currency } from '@/lib/constants/currency';
import type { InstrumentGroup, ScheduleFrequency } from '@/lib/constants/schedule';
import { ZERO, roundMoney, toDecimal } from './money';
import { addMonths, daysBetween, lastDayOfMonth, monthOfDate, shiftDate } from './months';

const PERIOD_MONTHS: Partial<Record<ScheduleFrequency, number>> = {
  monthly: 1,
  quarterly: 3,
  semiannual: 6,
  annual: 12,
};

const DAYS_PER_YEAR = 365;

export interface ScheduleTerms {
  instrument_group: InstrumentGroup;
  principal: string;
  /** Annual percent as paid into the bank. Null when `frequency` is `manual`. */
  coupon_rate_pct: string | null;
  frequency: ScheduleFrequency;
  first_payment_date: string | null;
  purchase_date: string;
  maturity_date: string | null;
  disposed_on: string | null;
}

export interface RateStep {
  effective_from: string;
  rate_pct: string;
}

export interface ScheduledPayment {
  date: string;
  amount: Decimal;
  rate_pct: string;
}

/** The last day the holding is held: the earlier of maturity and disposal, null when open-ended. */
export function lastHeldDate(terms: ScheduleTerms): string | null {
  const ends = [terms.maturity_date, terms.disposed_on].filter(
    (value): value is string => value !== null
  );
  return ends.length === 0 ? null : ends.sort()[0]!;
}

function rateOn(terms: ScheduleTerms, steps: readonly RateStep[], date: string): string | null {
  let current: RateStep | null = null;
  for (const step of steps) {
    if (step.effective_from <= date && (!current || step.effective_from > current.effective_from)) {
      current = step;
    }
  }
  return current?.rate_pct ?? terms.coupon_rate_pct;
}

function soldBeforePayout(terms: ScheduleTerms, payoutDate: string): boolean {
  return terms.disposed_on !== null && terms.disposed_on < (terms.maturity_date ?? payoutDate);
}

interface PaymentPeriod {
  date: string;
  accrues_from: string;
  accrues_to: string;
  /** A short last period up to a maturity that is off the payment cycle; always priced by days. */
  stub?: boolean;
}

/** Payment dates up to `until`, each with the days interest accrued for it. */
function paymentPeriods(terms: ScheduleTerms, until: string): PaymentPeriod[] {
  if (terms.frequency === 'manual') return [];

  if (terms.frequency === 'at_maturity') {
    const date = terms.first_payment_date ?? terms.maturity_date;
    if (!date || date > until || date <= terms.purchase_date || soldBeforePayout(terms, date)) {
      return [];
    }
    // Interest stops at maturity even when the bank pays it out later
    return [{ date, accrues_from: terms.purchase_date, accrues_to: terms.maturity_date ?? date }];
  }

  const periodMonths = PERIOD_MONTHS[terms.frequency]!;
  if (!terms.first_payment_date) return [];
  const lastHeld = lastHeldDate(terms);
  const end = lastHeld !== null && lastHeld < until ? lastHeld : until;

  const periods: PaymentPeriod[] = [];
  let previous = terms.purchase_date;
  for (let index = 0; ; index += 1) {
    const date = shiftDate(terms.first_payment_date, index * periodMonths);
    if (date > end) break;
    if (date > terms.purchase_date) {
      periods.push({ date, accrues_from: previous, accrues_to: date });
      previous = date;
    }
  }

  const maturity = terms.maturity_date;
  if (maturity !== null && maturity <= until && maturity > previous && lastHeld === maturity) {
    periods.push({ date: maturity, accrues_from: previous, accrues_to: maturity, stub: true });
  }
  return periods;
}

/** The period cut at every rate step inside it: a step applies from its own date. */
function rateSegments(
  terms: ScheduleTerms,
  steps: readonly RateStep[],
  period: PaymentPeriod
): Array<{ rate_pct: string; days: number }> {
  const cuts = steps
    .map((step) => step.effective_from)
    .filter((date) => date > period.accrues_from && date < period.accrues_to)
    .sort();
  const starts = [period.accrues_from, ...cuts];
  const segments: Array<{ rate_pct: string; days: number }> = [];
  for (const [index, start] of starts.entries()) {
    const ratePct = rateOn(terms, steps, start);
    if (ratePct === null) return [];
    segments.push({
      rate_pct: ratePct,
      days: daysBetween(start, starts[index + 1] ?? period.accrues_to),
    });
  }
  return segments;
}

/**
 * Every payment of a holding up to `until` (YYYY-MM-DD), each rounded once.
 * Bonds pay equal periods (principal × rate × months ÷ 12); time deposits, anything paid at
 * maturity and a short last period accrue by actual days over 365. A rate step splits its period by days.
 */
export function computePayments(
  terms: ScheduleTerms,
  steps: readonly RateStep[],
  currency: Currency,
  until: string
): ScheduledPayment[] {
  const principal = toDecimal(terms.principal);
  const periodMonths = PERIOD_MONTHS[terms.frequency];
  const alwaysByDays = terms.instrument_group === 'time_deposit' || periodMonths === undefined;

  return paymentPeriods(terms, until).flatMap((period) => {
    const segments = rateSegments(terms, steps, period);
    const totalDays = segments.reduce((sum, segment) => sum + segment.days, 0);
    if (segments.length === 0 || totalDays <= 0) return [];
    const byDays = alwaysByDays || period.stub === true;
    const amount = segments.reduce((sum, segment) => {
      const annual = principal.times(toDecimal(segment.rate_pct)).dividedBy(100);
      const share = byDays
        ? annual.times(segment.days).dividedBy(DAYS_PER_YEAR)
        : annual.times(periodMonths!).dividedBy(12).times(segment.days).dividedBy(totalDays);
      return sum.plus(share);
    }, ZERO);
    return [
      {
        date: period.date,
        amount: roundMoney(amount, currency),
        rate_pct: segments[segments.length - 1]!.rate_pct,
      },
    ];
  });
}

export type PaymentDateSource = 'terms' | 'last_receipt';

export interface EstimatedPayment {
  date: string;
  source: PaymentDateSource;
}

/**
 * When a scheduled payment of `month` should land: the date the terms give, else the day of
 * the holding's last receipt, held to the month's last day. Null when neither is known.
 */
export function estimatePaymentDate(
  month: string,
  termDates: readonly string[],
  lastReceiptDate: string | null
): EstimatedPayment | null {
  const fromTerms = [...termDates].sort()[0];
  if (fromTerms) return { date: fromTerms, source: 'terms' };
  if (!lastReceiptDate) return null;
  const sameDay = `${month}-${lastReceiptDate.slice(8, 10)}`;
  const lastDay = lastDayOfMonth(month);
  return { date: sameDay > lastDay ? lastDay : sameDay, source: 'last_receipt' };
}

/** The day of the month a holding pays on and where that comes from, for its terms list. */
export function paymentDayBasis(
  terms: ScheduleTerms,
  lastReceiptDate: string | null
): { day: number; source: PaymentDateSource } | null {
  const anchor =
    terms.frequency === 'manual'
      ? null
      : (terms.first_payment_date ??
        (terms.frequency === 'at_maturity' ? terms.maturity_date : null));
  if (anchor) return { day: Number(anchor.slice(8, 10)), source: 'terms' };
  if (lastReceiptDate) return { day: Number(lastReceiptDate.slice(8, 10)), source: 'last_receipt' };
  return null;
}

export interface RecordedMonths {
  /** The workspace's current month. */
  current: string;
  /** First and last month with any transaction; null when the workspace has none. */
  first: string | null;
  last: string | null;
}

export function isMonthClosed(month: string, recorded: RecordedMonths): boolean {
  if (recorded.first === null || recorded.last === null) return false;
  return month < recorded.current && month <= recorded.last && month >= recorded.first;
}

/** A past month from before the workspace kept records: its schedule is shown, not awaited. */
export function isBeforeRecords(month: string, recorded: RecordedMonths): boolean {
  return recorded.first !== null && month < recorded.first && month < recorded.current;
}

export type CellBasis = 'received' | 'missed' | 'scheduled' | 'override' | 'empty';

export interface ResolvedCell {
  basis: CellBasis;
  /** The one value the cell shows and totals count. Null for an empty cell. */
  amount: Decimal | null;
  /** What the schedule says for the month: the override if there is one, else the computed sum. */
  expected: Decimal | null;
}

/**
 * The one-value rule. A linked receipt always wins. Without one, a closed month counts zero
 * (flagged as missed when something was expected) and an open month shows the schedule.
 * The receipt and the schedule are never added together.
 */
export function resolveCell(facts: {
  closed: boolean;
  computed: Decimal | null;
  override: Decimal | null;
  received: Decimal | null;
}): ResolvedCell {
  const expected = facts.override ?? facts.computed;
  if (facts.received !== null) {
    return { basis: 'received', amount: facts.received, expected };
  }
  if (facts.closed) {
    return expected !== null && expected.greaterThan(0)
      ? { basis: 'missed', amount: ZERO, expected }
      : { basis: 'empty', amount: null, expected };
  }
  if (expected === null) return { basis: 'empty', amount: null, expected };
  return { basis: facts.override !== null ? 'override' : 'scheduled', amount: expected, expected };
}

export interface HoldingYearInput {
  year: number;
  /** The holding's own currency and the currency totals are reported in. */
  currency: Currency;
  reportCurrency: Currency;
  terms: ScheduleTerms;
  steps: readonly RateStep[];
  /** Hand-edited amounts by month (YYYY-MM), in the holding's currency. */
  overrides: ReadonlyMap<string, string>;
  /** Sum of linked receipts by month, in the holding's currency. */
  receipts: ReadonlyMap<string, string>;
  isClosed: (month: string) => boolean;
  /** Stored rate into the report currency for a month that has receipts. */
  storedRate: (month: string) => Decimal | null;
  /** The one assumed rate for months that show the schedule. */
  assumedRate: Decimal | null;
}

export interface HoldingCell extends ResolvedCell {
  month: string;
  held: boolean;
  matures: boolean;
  computed: Decimal | null;
  payment_dates: string[];
  /** `amount` in the report currency; null when empty or when no rate is known. */
  converted: Decimal | null;
  fx_rate: Decimal | null;
}

function yearMonths(year: number): string[] {
  const january = `${String(year).padStart(4, '0')}-01`;
  return Array.from({ length: 12 }, (_, index) => addMonths(january, index));
}

export function buildHoldingYear(input: HoldingYearInput): HoldingCell[] {
  const months = yearMonths(input.year);
  const payments = computePayments(
    input.terms,
    input.steps,
    input.currency,
    lastDayOfMonth(months[11]!)
  );
  const firstHeld = monthOfDate(input.terms.purchase_date);
  const lastHeld = lastHeldDate(input.terms);
  const lastHeldMonth = lastHeld === null ? null : monthOfDate(lastHeld);
  const sameCurrency = input.currency === input.reportCurrency;

  return months.map((month) => {
    const due = payments.filter((payment) => monthOfDate(payment.date) === month);
    const computed =
      due.length === 0 ? null : due.reduce((sum, payment) => sum.plus(payment.amount), ZERO);
    const override = input.overrides.get(month);
    const received = input.receipts.get(month);
    const cell = resolveCell({
      closed: input.isClosed(month),
      computed,
      override: override === undefined ? null : toDecimal(override),
      received: received === undefined ? null : toDecimal(received),
    });

    let rate: Decimal | null = null;
    if (cell.amount !== null) {
      if (sameCurrency) rate = toDecimal(1);
      else rate = cell.basis === 'received' ? input.storedRate(month) : input.assumedRate;
    }

    return {
      ...cell,
      month,
      held: month >= firstHeld && (lastHeldMonth === null || month <= lastHeldMonth),
      matures:
        input.terms.maturity_date !== null && monthOfDate(input.terms.maturity_date) === month,
      computed,
      payment_dates: due.map((payment) => payment.date),
      converted:
        cell.amount === null || rate === null
          ? null
          : roundMoney(cell.amount.times(rate), input.reportCurrency),
      fx_rate: sameCurrency ? null : rate,
    };
  });
}

export interface IncomeOnPriceInput {
  terms: ScheduleTerms;
  steps: readonly RateStep[];
  overrides: ReadonlyMap<string, string>;
  purchasePrice: string | null;
  currency: Currency;
  months: readonly string[];
}

function fullYearOfPayments(input: IncomeOnPriceInput): ScheduledPayment[] | null {
  const { terms, steps, currency, months } = input;
  const inWindow = (source: ScheduleTerms) =>
    computePayments(source, steps, currency, lastDayOfMonth(months.at(-1)!)).filter(
      (payment) => monthOfDate(payment.date) >= months[0]!
    );
  const periodMonths = PERIOD_MONTHS[terms.frequency]!;
  const payments = inWindow(terms);
  const withoutEnd = inWindow({ ...terms, maturity_date: null, disposed_on: null });
  const isWhole =
    payments.length === months.length / periodMonths &&
    payments.length === withoutEnd.length &&
    payments.every((payment, index) => payment.date === withoutEnd[index]!.date);
  return isWhole ? payments : null;
}

export function incomeOnPrice(input: IncomeOnPriceInput): string | null {
  const { terms, overrides, purchasePrice, months } = input;
  if (purchasePrice === null || terms.instrument_group === 'time_deposit') return null;
  if (terms.frequency === 'at_maturity') return null;

  let payments: ScheduledPayment[] = [];
  if (terms.frequency === 'manual') {
    const lastHeld = lastHeldDate(terms);
    if (lastHeld !== null && monthOfDate(lastHeld) < months.at(-1)!) return null;
  } else {
    const wholeYear = fullYearOfPayments(input);
    if (!wholeYear) return null;
    payments = wholeYear;
  }
  const income = months.reduce((total, month) => {
    const override = overrides.get(month);
    if (override !== undefined) return total.plus(toDecimal(override));
    return payments
      .filter((payment) => monthOfDate(payment.date) === month)
      .reduce((sum, payment) => sum.plus(payment.amount), total);
  }, ZERO);
  if (!income.greaterThan(0)) return null;
  return income.dividedBy(toDecimal(purchasePrice)).times(100).toDecimalPlaces(2).toString();
}
