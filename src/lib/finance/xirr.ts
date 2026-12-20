import Decimal from 'decimal.js';
import { toDecimal, type DecimalInput } from './money';
import { daysBetween } from './months';

export interface DatedCashflow {
  /** YYYY-MM-DD */
  date: string;
  /** Money into the investment is negative, money out of it (and its closing value) positive. */
  amount: DecimalInput;
}

export type XirrStatus =
  'ok' | 'no_cashflows' | 'insufficient_cashflows' | 'no_sign_change' | 'not_converged';

export type XirrResult =
  { status: 'ok'; rate: Decimal } | { status: Exclude<XirrStatus, 'ok'>; rate: null };

// Root finding needs far fewer digits than money sums, and exp/ln cost grows with precision.
const Solver = Decimal.clone({ precision: 24, rounding: Decimal.ROUND_HALF_UP });
const DAYS_PER_YEAR = 365;
const TOLERANCE = new Solver('1e-10');
const NEWTON_ITERATIONS = 50;
const BISECTION_ITERATIONS = 200;
const LOWEST_RATE = new Solver('-0.999999');
const HIGHEST_RATE = new Solver(10);
const FIRST_GUESS = new Solver('0.1');

interface TimedFlow {
  amount: Decimal;
  years: Decimal;
}

function failed(status: Exclude<XirrStatus, 'ok'>): XirrResult {
  return { status, rate: null };
}

function presentValue(flows: readonly TimedFlow[], rate: Decimal): Decimal {
  const logGrowth = rate.plus(1).ln();
  return flows.reduce(
    (total, flow) => total.plus(flow.amount.times(flow.years.times(logGrowth).negated().exp())),
    new Solver(0)
  );
}

function presentValueSlope(flows: readonly TimedFlow[], rate: Decimal): Decimal {
  const growth = rate.plus(1);
  const logGrowth = growth.ln();
  return flows.reduce(
    (total, flow) =>
      total.minus(
        flow.amount
          .times(flow.years)
          .times(flow.years.times(logGrowth).negated().exp())
          .dividedBy(growth)
      ),
    new Solver(0)
  );
}

function newton(flows: readonly TimedFlow[]): Decimal | null {
  let rate = FIRST_GUESS;
  for (let i = 0; i < NEWTON_ITERATIONS; i++) {
    const slope = presentValueSlope(flows, rate);
    if (slope.isZero() || !slope.isFinite()) return null;
    const next = rate.minus(presentValue(flows, rate).dividedBy(slope));
    if (!next.isFinite() || next.lte(LOWEST_RATE) || next.gt(HIGHEST_RATE)) return null;
    if (next.minus(rate).abs().lt(TOLERANCE)) return next;
    rate = next;
  }
  return null;
}

function bisect(flows: readonly TimedFlow[]): Decimal | null {
  let low = LOWEST_RATE;
  let high = HIGHEST_RATE;
  let lowValue = presentValue(flows, low);
  const highValue = presentValue(flows, high);
  if (lowValue.isZero()) return low;
  if (highValue.isZero()) return high;
  if (lowValue.isNegative() === highValue.isNegative()) return null;

  for (let i = 0; i < BISECTION_ITERATIONS; i++) {
    const middle = low.plus(high).dividedBy(2);
    const middleValue = presentValue(flows, middle);
    if (middleValue.isZero() || high.minus(low).abs().lt(TOLERANCE)) return middle;
    if (middleValue.isNegative() === lowValue.isNegative()) {
      low = middle;
      lowValue = middleValue;
    } else {
      high = middle;
    }
  }
  return null;
}

/**
 * Annualized money-weighted return (actual/365) as a fraction: 0.1 is 10% a year.
 * Searches rates between -99.9999% and 1000%; a root outside that range is `not_converged`.
 */
export function xirr(cashflows: readonly DatedCashflow[]): XirrResult {
  const byDate = new Map<string, Decimal>();
  for (const flow of cashflows) {
    const amount = new Solver(toDecimal(flow.amount));
    byDate.set(flow.date, (byDate.get(flow.date) ?? new Solver(0)).plus(amount));
  }
  const dated = [...byDate.entries()]
    .filter(([, amount]) => !amount.isZero())
    .sort(([a], [b]) => a.localeCompare(b));

  if (dated.length === 0) return failed('no_cashflows');
  if (dated.length < 2) return failed('insufficient_cashflows');
  const hasInflow = dated.some(([, amount]) => amount.isPositive());
  const hasOutflow = dated.some(([, amount]) => amount.isNegative());
  if (!hasInflow || !hasOutflow) return failed('no_sign_change');

  const firstDate = dated[0]![0];
  const flows: TimedFlow[] = dated.map(([date, amount]) => ({
    amount,
    years: new Solver(daysBetween(firstDate, date)).dividedBy(DAYS_PER_YEAR),
  }));

  const rate = newton(flows) ?? bisect(flows);
  return rate === null ? failed('not_converged') : { status: 'ok', rate };
}
