import Decimal from 'decimal.js';
import { CURRENCY_META, DEFAULT_CURRENCY, type Currency } from '@/lib/constants/currency';
import {
  displayDecimals,
  formatCurrency as formatCurrencyCore,
  hidesDecimals,
  type FormatCurrencyOptions,
} from './currency-core';

Decimal.set({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
});

function safeDecimal(value: unknown): Decimal | null {
  try {
    const decimal = new Decimal((value ?? '0') as string | number);
    return decimal.isFinite() ? decimal : null;
  } catch {
    return null;
  }
}

function toNumber(value: string | number, currency: Currency | string): number {
  const wholeUnits = hidesDecimals(currency);
  if (typeof value === 'number' && !wholeUnits) {
    return Number.isFinite(value) ? value : 0;
  }

  const decimal = safeDecimal(value);
  if (decimal === null) {
    return 0;
  }
  if (!wholeUnits) {
    return decimal.toNumber();
  }

  return decimal
    .toDecimalPlaces(CURRENCY_META[currency as Currency].decimals, Decimal.ROUND_HALF_UP)
    .toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
    .toNumber();
}

export function formatCurrency(
  amount: string | number,
  currency: Currency | string = DEFAULT_CURRENCY,
  options?: FormatCurrencyOptions
): string {
  return formatCurrencyCore(toNumber(amount, currency), currency, options);
}

/** Formats decimal text without passing the amount through a floating-point number. */
export function formatExactCurrency(amount: string, currency: Currency): string {
  const meta = CURRENCY_META[currency];
  const decimals = displayDecimals(currency);
  const rounded = (safeDecimal(amount) ?? new Decimal(0))
    .toDecimalPlaces(meta.decimals, Decimal.ROUND_HALF_UP)
    .toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP);
  const [integer, fraction] = rounded.abs().toFixed(decimals).split('.');
  const whole = new Intl.NumberFormat(meta.locale).format(BigInt(integer));
  const fractionLabel = fraction && /[1-9]/.test(fraction) ? meta.decimalSeparator + fraction : '';
  return `${rounded.isNegative() && !rounded.isZero() ? '-' : ''}${meta.symbol}${whole}${fractionLabel}`;
}
