import Decimal from 'decimal.js';
import type { Currency } from '@/lib/constants/currency';

/**
 * decimal.js for analytics, FX and FIRE math: 34 significant digits while computing, rounded
 * once on output, half up. The rounding rules per kind of figure are in ADR 016, Decimals.
 */
export const FinanceDecimal = Decimal.clone({ precision: 34, rounding: Decimal.ROUND_HALF_UP });
export type FinanceDecimal = Decimal;

export const RATE_DECIMALS = 6;
export const REPORTED_RATE_DIGITS = 12;
export const PERCENT_DECIMALS = 2;
export const XIRR_PERCENT_DECIMALS = 4;

const WHOLE_UNIT_CURRENCIES: ReadonlySet<Currency> = new Set<Currency>(['IDR', 'JPY', 'KRW']);

export type DecimalInput = string | number | Decimal;

/** Strict parse: throws on anything that is not a finite decimal. */
export function toDecimal(value: DecimalInput): Decimal {
  const parsed = new FinanceDecimal(value);
  if (!parsed.isFinite()) {
    throw new Error(`Not a finite decimal: ${String(value)}`);
  }
  return parsed;
}

export const ZERO = new FinanceDecimal(0);

export function reportingDecimals(currency: Currency): 0 | 2 {
  return WHOLE_UNIT_CURRENCIES.has(currency) ? 0 : 2;
}

/** Fixed-point string that never reads "-0.00" for a value that rounds to zero. */
function fixed(value: Decimal, decimals: number): string {
  const rounded = value.toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP);
  return (rounded.isZero() ? ZERO : rounded).toFixed(decimals);
}

export function roundMoney(value: DecimalInput, currency: Currency): Decimal {
  return toDecimal(value).toDecimalPlaces(reportingDecimals(currency), Decimal.ROUND_HALF_UP);
}

/** Serialize a derived amount at the currency's reporting precision. */
export function moneyString(value: DecimalInput, currency: Currency): string {
  return fixed(toDecimal(value), reportingDecimals(currency));
}

/** Serialize a stored amount without changing its value: plain notation, at most 2 decimals. */
export function storedAmountString(value: DecimalInput): string {
  return toDecimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed();
}

export function rateString(value: DecimalInput): string {
  return toDecimal(value).toDecimalPlaces(RATE_DECIMALS, Decimal.ROUND_HALF_UP).toFixed();
}

/**
 * A rate a response reports: 6 decimals from 1 up, 12 significant digits below 1. The
 * reciprocal of 15850 is 0.0000630915, which 6 decimals would cut to 2 digits.
 */
export function reportedRateString(value: DecimalInput): string {
  const rate = toDecimal(value);
  if (rate.gte(1)) return rateString(rate);
  return rate.toSignificantDigits(REPORTED_RATE_DIGITS, Decimal.ROUND_HALF_UP).toFixed();
}

export function percentString(value: DecimalInput, decimals = PERCENT_DECIMALS): string {
  return fixed(toDecimal(value), decimals);
}

/** `part / total * 100`, or null when the total is zero. */
export function percentOf(part: DecimalInput, total: DecimalInput): Decimal | null {
  const denominator = toDecimal(total);
  if (denominator.isZero()) return null;
  return toDecimal(part).dividedBy(denominator).times(100);
}

/**
 * Rounds parts so they add up to the rounded total: the largest part takes the rounding
 * difference. A gap wider than rounding explains is left to show.
 */
export function moneyStringsSummingTo(
  parts: readonly DecimalInput[],
  total: DecimalInput,
  currency: Currency
): string[] {
  const rounded = parts.map((part) => roundMoney(part, currency));
  const gap = roundMoney(total, currency).minus(sumDecimals(rounded));
  const unit = new Decimal(10).pow(-reportingDecimals(currency));
  if (!gap.isZero() && gap.abs().lte(unit.times(parts.length))) {
    const largest = rounded.reduce(
      (best, part, index) => (part.abs().gt(rounded[best]!.abs()) ? index : best),
      0
    );
    rounded[largest] = rounded[largest]!.plus(gap);
  }
  return rounded.map((part) => moneyString(part, currency));
}

export function sumDecimals(values: readonly DecimalInput[]): Decimal {
  return values.reduce<Decimal>((total, value) => total.plus(toDecimal(value)), ZERO);
}
