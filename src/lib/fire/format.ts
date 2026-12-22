/** Display formatting for the contract's decimal strings. No decimal.js, so client scripts can use it. */
import { CURRENCY_META, type Currency } from '@/lib/constants/currency';
import { hidesDecimals, roundDigitsToWhole } from '@/lib/formatting/currency-core';

const groupers = new Map<string, Intl.NumberFormat>();

function groupDigits(digits: string, locale: string): string {
  let grouper = groupers.get(locale);
  if (!grouper) {
    grouper = new Intl.NumberFormat(locale);
    groupers.set(locale, grouper);
  }
  return grouper.format(BigInt(digits));
}

/** "-1234567.50" becomes "-Rp1.234.567,50". The digits are never read as a float. */
export function formatMoneyString(amount: string, currency: Currency): string {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(amount);
  if (!match) return amount;
  const [, sign = '', storedWhole = '0', storedFraction = ''] = match;
  const meta = CURRENCY_META[currency];
  const wholeUnits = hidesDecimals(currency);
  const whole = wholeUnits
    ? roundDigitsToWhole(storedWhole, storedFraction, meta.decimals)
    : storedWhole;
  const fraction = wholeUnits ? '' : storedFraction;
  const cents = /[1-9]/.test(fraction) ? meta.decimalSeparator + fraction : '';
  const isZero = !/[1-9]/.test(whole + fraction);
  return `${isZero ? '' : sign}${meta.symbol}${groupDigits(whole, meta.locale)}${cents}`;
}

/** A plain number in the currency's grouping, for rates: "16250.5" becomes "16.250,5" in IDR. */
export function formatRateString(rate: string, quoteCurrency: Currency): string {
  const [whole = '0', fraction = ''] = rate.split('.');
  const meta = CURRENCY_META[quoteCurrency];
  const trimmed = fraction.replace(/0+$/, '');
  return groupDigits(whole, meta.locale) + (trimmed ? meta.decimalSeparator + trimmed : '');
}

/** "42.50" becomes "42.5%". Percentages are display-only figures, so a float is fine here. */
export function formatPercentString(pct: string, decimals = 1): string {
  return `${Number(pct).toFixed(decimals)}%`;
}

// Widest digit advance among the faces in --font-mono, in em
const MONO_ADVANCE_EM = 0.62;

/** Inline style that shrinks a monospace figure to one line of its query container, up to `maxRem`. */
export function fitFigureStyle(text: string, maxRem: number): string {
  const widthEm = (Math.max(text.length, 1) * MONO_ADVANCE_EM).toFixed(2);
  return `font-size: min(${maxRem}rem, calc(100cqi / ${widthEm}))`;
}
