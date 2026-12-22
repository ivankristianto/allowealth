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

type HiddenDecimalsSource = () => readonly string[] | undefined;

const HIDE_DECIMALS_ATTRIBUTE = 'hideDecimals';
const NO_CURRENCIES: readonly string[] = [];
let documentListCache = { attribute: '', currencies: NO_CURRENCIES };

function readDocumentHiddenDecimals(): readonly string[] {
  if (typeof document === 'undefined') return NO_CURRENCIES;
  const attribute = document.documentElement.dataset[HIDE_DECIMALS_ATTRIBUTE] ?? '';
  if (attribute !== documentListCache.attribute) {
    documentListCache = { attribute, currencies: attribute.split(' ').filter(Boolean) };
  }
  return documentListCache.currencies;
}

let hiddenDecimalsSource: HiddenDecimalsSource = () => undefined;

export function setHiddenDecimalsSource(source: HiddenDecimalsSource): void {
  hiddenDecimalsSource = source;
}

export function hiddenDecimalCurrencies(): readonly string[] {
  return hiddenDecimalsSource() ?? readDocumentHiddenDecimals();
}

export function showsAsZero(formatted: string): boolean {
  return !/[1-9]/.test(formatted);
}

export function hidesDecimals(currency: Currency | string): boolean {
  return hiddenDecimalCurrencies().includes(currency);
}

export function displayDecimals(currency: Currency): number {
  return hidesDecimals(currency) ? 0 : CURRENCY_META[currency].decimals;
}

export function roundDigitsToWhole(whole: string, fraction: string, decimals: number): string {
  const scale = 10n ** BigInt(decimals);
  const kept = fraction.slice(0, decimals).padEnd(decimals, '0');
  const units =
    BigInt(whole || '0') * scale +
    BigInt(kept || '0') +
    ((fraction[decimals] ?? '0') >= '5' ? 1n : 0n);
  return ((units * 2n + scale) / (scale * 2n)).toString();
}

function wholeUnitsOf(absolute: number, decimals: number): bigint | number {
  const [whole = '0', fraction = ''] = absolute.toFixed(decimals).split('.');
  return /^\d+$/.test(whole)
    ? BigInt(roundDigitsToWhole(whole, fraction, decimals))
    : Math.round(absolute);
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
  const wholeUnits = hidesDecimals(normalizedCurrency);
  const formatter = options.compact
    ? compactFormatters[normalizedCurrency]
    : wholeUnits || (options.trimZeroFraction && hasZeroFraction)
      ? wholeNumberFormatters[normalizedCurrency]
      : numberFormatters[normalizedCurrency];
  const formatted = formatter.format(wholeUnits ? wholeUnitsOf(absolute, meta.decimals) : absolute);
  const roundsToZero = wholeUnits && showsAsZero(formatted);
  const sign = safeAmount < 0 && !roundsToZero ? '-' : '';
  const symbol = options.symbol === false ? '' : meta.symbol;
  return `${sign}${symbol}${formatted}`;
}
