import { CURRENCY_META, type Currency } from '@/lib/constants/currency';

function parseGrouped(
  value: string,
  decimal: string,
  separator: string,
  decimals: number,
  groupingWidth: number
): string | null {
  const [integer = '', fraction, extra] = value.split(decimal);
  if (extra !== undefined || (!integer && !fraction)) return null;
  if (fraction !== undefined && (!/^\d+$/.test(fraction) || fraction.length > decimals)) {
    return null;
  }

  const groups = integer.split(separator);
  if (!groups.every((group) => /^\d*$/.test(group))) return null;
  if (groups.length > 1) {
    const [leading = '', ...middle] = groups.slice(0, -1);
    if (
      !leading.length ||
      leading.length > groupingWidth ||
      groups.at(-1)?.length !== 3 ||
      !middle.every((group) => group.length === groupingWidth)
    ) {
      return null;
    }
  }

  const whole = groups.join('').replace(/^0+(?=\d)/, '') || '0';
  return fraction ? `${whole}.${fraction}` : whole;
}

export function parsePastedAmount(raw: string, currency: Currency): string | null {
  const { code, symbol, decimalSeparator, thousandsSeparator, decimals } = CURRENCY_META[currency];
  const value = raw.replace(code, '').replace(symbol, '').trim();
  return (
    (currency === 'INR'
      ? parseGrouped(value, decimalSeparator, thousandsSeparator, decimals, 2)
      : null) ??
    parseGrouped(value, decimalSeparator, thousandsSeparator, decimals, 3) ??
    parseGrouped(value, thousandsSeparator, decimalSeparator, decimals, 3)
  );
}
