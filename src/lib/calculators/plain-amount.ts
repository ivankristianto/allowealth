const PLAIN_AMOUNT = /^(-?)(\d+)(?:\.(\d+))?$/;

function units(value: string, scale: number): bigint {
  const [, sign, whole = '0', fraction = ''] = PLAIN_AMOUNT.exec(value) ?? [];
  const scaled = BigInt(whole + fraction.padEnd(scale, '0').slice(0, scale));
  return sign ? -scaled : scaled;
}

function scaleOf(...values: string[]): number {
  return Math.max(...values.map((value) => value.split('.')[1]?.length ?? 0));
}

function plain(value: bigint, scale: number): string {
  const digits = (value < 0n ? -value : value).toString().padStart(scale + 1, '0');
  const cut = digits.length - scale;
  const fraction = scale ? `.${digits.slice(cut)}` : '';
  return `${value < 0n ? '-' : ''}${digits.slice(0, cut)}${fraction}`;
}

export function addAmounts(left: string, right: string): string {
  const scale = scaleOf(left, right);
  return plain(units(left, scale) + units(right, scale), scale);
}

export function subtractAmounts(left: string, right: string): string {
  const scale = scaleOf(left, right);
  return plain(units(left, scale) - units(right, scale), scale);
}

export function isZeroAmount(value: string): boolean {
  return !/[1-9]/.test(value);
}

export function isAmountAbove(value: string, limit: string): boolean {
  return !isZeroAmount(value) && /^\d/.test(value) && !subtractAmounts(limit, value).match(/^\d/);
}
