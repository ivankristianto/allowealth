import Decimal from 'decimal.js';
import { CURRENCY_META, DEFAULT_CURRENCY, type Currency } from '@/lib/constants/currency';
import { formatCurrency as formatCurrencyCore, type FormatCurrencyOptions } from './currency-core';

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

function toNumber(value: string | number): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }

  const decimal = safeDecimal(value);
  if (decimal === null) {
    return 0;
  }

  return decimal.toNumber();
}

export function formatCurrency(
  amount: string | number,
  currency: Currency | string = DEFAULT_CURRENCY,
  options?: FormatCurrencyOptions
): string {
  return formatCurrencyCore(toNumber(amount), currency, options);
}

/** Formats decimal text without passing the amount through a floating-point number. */
export function formatExactCurrency(amount: string, currency: Currency): string {
  const meta = CURRENCY_META[currency];
  const rounded = (safeDecimal(amount) ?? new Decimal(0)).toDecimalPlaces(meta.decimals);
  const [integer, fraction] = rounded.abs().toFixed(meta.decimals).split('.');
  const whole = new Intl.NumberFormat(meta.locale).format(BigInt(integer));
  const fractionLabel = fraction && /[1-9]/.test(fraction) ? meta.decimalSeparator + fraction : '';
  return `${rounded.isNegative() && !rounded.isZero() ? '-' : ''}${meta.symbol}${whole}${fractionLabel}`;
}
