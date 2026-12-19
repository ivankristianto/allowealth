import Decimal from 'decimal.js';
import type { Currency } from '@/lib/constants/currency';

/**
 * Decimal rules for analytics, FX and FIRE math.
 *
 * - Every amount, rate and percentage is a decimal.js value while it is being computed and a
 *   plain decimal string ("1234.50", never exponent notation) once it is stored or serialized.
 * - Intermediate results keep 34 significant digits. Rounding happens once, on output, half up.
 * - Stored transaction and balance amounts keep their own 2 decimal places and are never rewritten.
 * - Derived amounts (conversions, sums, averages) round to the currency's reporting precision:
 *   whole units for IDR, JPY and KRW, 2 decimals for every other currency.
 * - FX rates carry up to 6 decimals, percentages 2, XIRR percentages 4.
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

export function sumDecimals(values: readonly DecimalInput[]): Decimal {
  return values.reduce<Decimal>((total, value) => total.plus(toDecimal(value)), ZERO);
}
