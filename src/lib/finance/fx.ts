import type Decimal from 'decimal.js';
import { FinanceDecimal, toDecimal, type DecimalInput } from './money';
import { addMonths } from './months';

export interface MonthlyRate {
  month: string;
  rate: string;
}

export type FxRateSource = 'identity' | 'spot' | 'previous_month' | 'next_month' | 'default';

export interface ResolvedRate {
  rate: Decimal;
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

function defaultRate(fallback: DecimalInput | null | undefined): ResolvedRate | null {
  if (fallback === null || fallback === undefined) return null;
  return { rate: toDecimal(fallback), source: 'default', source_month: null };
}

/**
 * Rate for one month. Falls back, in order, to the closest earlier stored month, the closest
 * later stored month, then `fallback` (the workspace default). Null when none of them exists.
 */
export function resolveMonthlyRate(
  rates: readonly MonthlyRate[],
  month: string,
  fallback?: DecimalInput | null
): ResolvedRate | null {
  let previous: MonthlyRate | null = null;
  let next: MonthlyRate | null = null;

  for (const entry of rates) {
    if (entry.month === month) {
      return { rate: toDecimal(entry.rate), source: 'spot', source_month: entry.month };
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
      rate: toDecimal(previous.rate),
      source: 'previous_month',
      source_month: previous.month,
    };
  }
  if (next) {
    return { rate: toDecimal(next.rate), source: 'next_month', source_month: next.month };
  }
  return defaultRate(fallback);
}

/** The most recent stored rate at or before `asOfMonth` (any month when omitted), else `fallback`. */
export function latestRate(
  rates: readonly MonthlyRate[],
  fallback?: DecimalInput | null,
  asOfMonth?: string
): ResolvedRate | null {
  let latest: MonthlyRate | null = null;
  for (const entry of rates) {
    if (asOfMonth !== undefined && entry.month > asOfMonth) continue;
    if (latest === null || entry.month > latest.month) latest = entry;
  }
  if (latest) {
    return { rate: toDecimal(latest.rate), source: 'spot', source_month: latest.month };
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
  fallback?: DecimalInput | null,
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

/** Turn stored base→quote rates into quote→base rates. */
export function invertRates(rates: readonly MonthlyRate[]): MonthlyRate[] {
  const one = new FinanceDecimal(1);
  return rates.map((entry) => ({
    month: entry.month,
    rate: one.dividedBy(toDecimal(entry.rate)).toFixed(),
  }));
}
