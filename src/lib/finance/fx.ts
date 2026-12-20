import type Decimal from 'decimal.js';
import { FinanceDecimal, toDecimal, type DecimalInput } from './money';
import { addMonths } from './months';

export interface MonthlyRate {
  month: string;
  rate: string;
  /** Set when `rate` is the reciprocal of a rate stored the other way round. */
  stored_inverse?: string;
}

export type FxRateSource = 'identity' | 'spot' | 'previous_month' | 'next_month' | 'default';

export interface ResolvedRate {
  /** Multiplier. For a pair stored the other way round this is a reciprocal, for display only. */
  rate: Decimal;
  /** The stored rate of an inverted pair. `applyRate` divides by it and never rounds a reciprocal. */
  divisor?: Decimal;
  source: FxRateSource;
  /** The stored month the rate came from; null for identity and default rates. */
  source_month: string | null;
}

export interface MedianRate {
  rate: Decimal;
  source: 'median' | 'default';
  months_used: number;
}

export const IDENTITY_RATE: ResolvedRate = {
  rate: new FinanceDecimal(1),
  source: 'identity',
  source_month: null,
};

export type FallbackRate = DecimalInput | Pick<MonthlyRate, 'rate' | 'stored_inverse'>;

function rateParts(entry: Pick<MonthlyRate, 'rate' | 'stored_inverse'>) {
  return entry.stored_inverse === undefined
    ? { rate: toDecimal(entry.rate) }
    : { rate: toDecimal(entry.rate), divisor: toDecimal(entry.stored_inverse) };
}

function defaultRate(fallback: FallbackRate | null | undefined): ResolvedRate | null {
  if (fallback === null || fallback === undefined) return null;
  const parts =
    typeof fallback === 'object' && 'rate' in fallback
      ? rateParts(fallback)
      : { rate: toDecimal(fallback) };
  return { ...parts, source: 'default', source_month: null };
}

/**
 * Rate for one month. Falls back, in order, to the closest earlier stored month, the closest
 * later stored month, then `fallback` (the workspace default). Null when none of them exists.
 */
export function resolveMonthlyRate(
  rates: readonly MonthlyRate[],
  month: string,
  fallback?: FallbackRate | null
): ResolvedRate | null {
  let previous: MonthlyRate | null = null;
  let next: MonthlyRate | null = null;

  for (const entry of rates) {
    if (entry.month === month) {
      return { ...rateParts(entry), source: 'spot', source_month: entry.month };
    }
    if (entry.month < month && (previous === null || entry.month > previous.month)) {
      previous = entry;
    }
    if (entry.month > month && (next === null || entry.month < next.month)) {
      next = entry;
    }
  }

  if (previous) {
    return {
      ...rateParts(previous),
      source: 'previous_month',
      source_month: previous.month,
    };
  }
  if (next) {
    return { ...rateParts(next), source: 'next_month', source_month: next.month };
  }
  return defaultRate(fallback);
}

/** The most recent stored rate at or before `asOfMonth` (any month when omitted), else `fallback`. */
export function latestRate(
  rates: readonly MonthlyRate[],
  fallback?: FallbackRate | null,
  asOfMonth?: string
): ResolvedRate | null {
  let latest: MonthlyRate | null = null;
  for (const entry of rates) {
    if (asOfMonth !== undefined && entry.month > asOfMonth) continue;
    if (latest === null || entry.month > latest.month) latest = entry;
  }
  if (latest) {
    return { ...rateParts(latest), source: 'spot', source_month: latest.month };
  }
  return defaultRate(fallback);
}

/**
 * Median of the stored rates in the `windowMonths` months ending at `endMonth`. Missing months
 * are left out, not filled. With no stored month in the window it returns `fallback`.
 */
export function medianRate(
  rates: readonly MonthlyRate[],
  endMonth: string,
  fallback?: FallbackRate | null,
  windowMonths = 12
): MedianRate | null {
  const startMonth = addMonths(endMonth, -(windowMonths - 1));
  const inWindow = rates
    .filter((entry) => entry.month >= startMonth && entry.month <= endMonth)
    .map((entry) => toDecimal(entry.rate))
    .sort((a, b) => a.comparedTo(b));

  if (inWindow.length === 0) {
    const fallbackRate = defaultRate(fallback);
    return fallbackRate ? { rate: fallbackRate.rate, source: 'default', months_used: 0 } : null;
  }

  const middle = Math.floor(inWindow.length / 2);
  const rate =
    inWindow.length % 2 === 1
      ? inWindow[middle]!
      : inWindow[middle - 1]!.plus(inWindow[middle]!).dividedBy(2);
  return { rate, source: 'median', months_used: inWindow.length };
}

/** `amount` of the base currency in quote units, unrounded. */
export function convertAmount(amount: DecimalInput, rate: DecimalInput): Decimal {
  return toDecimal(amount).times(toDecimal(rate));
}

/** `amount` converted at a resolved rate, unrounded: multiplied, or divided for an inverted pair. */
export function applyRate(amount: DecimalInput, rate: ResolvedRate): Decimal {
  return rate.divisor
    ? toDecimal(amount).dividedBy(rate.divisor)
    : toDecimal(amount).times(rate.rate);
}

/** Turn stored base→quote rates into quote→base rates that remember the stored value. */
export function invertRates(rates: readonly MonthlyRate[]): MonthlyRate[] {
  const one = new FinanceDecimal(1);
  return rates.map((entry) => ({
    month: entry.month,
    rate: one.dividedBy(toDecimal(entry.rate)).toFixed(),
    stored_inverse: entry.rate,
  }));
}
