import {
  CURRENCY_META,
  DEFAULT_CURRENCY,
  isValidCurrency,
  type Currency,
} from '@/lib/constants/currency';

const numberFormatters = Object.fromEntries(
  Object.entries(CURRENCY_META).map(([code, meta]) => [
    code,
    new Intl.NumberFormat(meta.locale, {
      minimumFractionDigits: meta.decimals,
      maximumFractionDigits: meta.decimals,
    }),
  ])
) as Record<Currency, Intl.NumberFormat>;

const wholeNumberFormatters = Object.fromEntries(
  Object.entries(CURRENCY_META).map(([code, meta]) => [
    code,
    new Intl.NumberFormat(meta.locale, { maximumFractionDigits: 0 }),
  ])
) as Record<Currency, Intl.NumberFormat>;

const compactFormatters = Object.fromEntries(
  Object.entries(CURRENCY_META).map(([code, meta]) => [
    code,
    new Intl.NumberFormat(meta.locale, { notation: 'compact', maximumSignificantDigits: 3 }),
  ])
) as Record<Currency, Intl.NumberFormat>;

export interface FormatCurrencyOptions {
  /** Drop the fraction when it rounds to zero (Rp150.000 instead of Rp150.000,00) */
  trimZeroFraction?: boolean;
  /** Locale short form for tight spaces (Rp46,3 jt, $4.5K); pair it with the full value for screen readers */
  compact?: boolean;
  /** Leave out the currency symbol where the currency is shown elsewhere (list rows) */
  symbol?: boolean;
}

function normalizeCurrency(code?: Currency | string): Currency {
  if (code && isValidCurrency(code)) {
    return code;
  }
  return DEFAULT_CURRENCY;
}

function normalizeAmount(amount: number): number {
  return Number.isFinite(amount) ? amount : 0;
}

export function formatCurrency(
  amount: number,
  currency: Currency | string = DEFAULT_CURRENCY,
  options: FormatCurrencyOptions = {}
): string {
  const safeAmount = normalizeAmount(amount);
  const normalizedCurrency = normalizeCurrency(currency);
  const meta = CURRENCY_META[normalizedCurrency];
  const absolute = Math.abs(safeAmount);
  const scale = 10 ** meta.decimals;
  const hasZeroFraction = Math.round(absolute * scale) % scale === 0;
  const formatter = options.compact
    ? compactFormatters[normalizedCurrency]
    : options.trimZeroFraction && hasZeroFraction
      ? wholeNumberFormatters[normalizedCurrency]
      : numberFormatters[normalizedCurrency];
  const formatted = formatter.format(absolute);
  const sign = safeAmount < 0 ? '-' : '';
  const symbol = options.symbol === false ? '' : meta.symbol;
  return `${sign}${symbol}${formatted}`;
}
