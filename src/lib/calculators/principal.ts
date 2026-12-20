import { CURRENCY_META, type Currency } from '@/lib/constants/currency';

function parseLocalizedPrincipal(
  value: string,
  decimal: string,
  separator: string,
  decimals: number,
  groupingWidth: number
): number | null {
  const negative = value.startsWith('-');
  const [integer, fraction, extra] = (negative ? value.slice(1) : value).split(decimal);
  if (extra !== undefined || (!integer && !fraction)) return null;
  if (fraction !== undefined && (!/^\d+$/.test(fraction) || fraction.length > decimals)) {
    return null;
  }

  const groups = integer.split(separator);
  if (!groups.every((group) => /^\d*$/.test(group))) return null;
  if (groups.length > 1) {
    const [leading, ...middle] = groups.slice(0, -1);
    if (
      !leading.length ||
      leading.length > groupingWidth ||
      groups.at(-1)?.length !== 3 ||
      !middle.every((group) => group.length === groupingWidth)
    ) {
      return null;
    }
  }

  const amount = Number(`${groups.join('') || '0'}.${fraction ?? '0'}`);
  if (!Number.isFinite(amount)) return null;
  return negative ? -amount : amount;
}

export function parseCalculatorPrincipal(raw: string, currency: Currency): number | null {
  const value = raw.trim();
  const { decimalSeparator, thousandsSeparator, decimals } = CURRENCY_META[currency];
  return (
    (currency === 'INR'
      ? parseLocalizedPrincipal(value, decimalSeparator, thousandsSeparator, decimals, 2)
      : null) ??
    parseLocalizedPrincipal(value, decimalSeparator, thousandsSeparator, decimals, 3) ??
    parseLocalizedPrincipal(value, thousandsSeparator, decimalSeparator, decimals, 3)
  );
}
