export const limit = 600;

export function term(months: number) {
  if (!Number.isInteger(months) || months < 1 || months > limit)
    throw new RangeError('Term must be 1 to 600 months');
  return months;
}

export function rounded(value: bigint, divisor: bigint) {
  return (value + divisor / 2n) / divisor;
}

function decimal(value: string) {
  if (typeof value !== 'string' || value.length > 128 || !/^\d+(\.\d+)?$/.test(value))
    throw new RangeError('Expected a nonnegative decimal');
  const [whole, fraction = ''] = value.split('.');
  return { numerator: BigInt(whole + fraction), denominator: 10n ** BigInt(fraction.length) };
}

export function monthlyRate(value: string) {
  const { numerator, denominator } = decimal(value);
  if (denominator > 10n ** 12n)
    throw new RangeError('Annual rate supports up to 12 decimal places');
  if (numerator > 100n * denominator) throw new RangeError('Annual rate must be 0 to 100 percent');
  const divisor = 1200n * denominator;
  let a = divisor;
  let b = numerator;
  while (b) {
    [a, b] = [b, a % b];
  }
  return { numerator: numerator / a, denominator: divisor / a };
}

export function currency(digits = 2) {
  if (!Number.isInteger(digits) || digits < 0 || digits > 4)
    throw new RangeError('Expected 0 to 4 currency digits');
  const scale = 10n ** BigInt(digits);
  function parse(value: string) {
    const { numerator, denominator } = decimal(value);
    return rounded(numerator * scale, denominator);
  }
  function format(value: bigint): string {
    if (value < 0n) return '-' + format(-value);
    if (!digits) return String(value);
    return String(value / scale) + '.' + String(value % scale).padStart(digits, '0');
  }
  return { parse, format };
}
