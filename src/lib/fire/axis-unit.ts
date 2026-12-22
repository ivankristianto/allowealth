/** One unit for a chart's money axis, named in words: "IDR · millions", as the Reports overview does. */

export interface AxisUnit {
  divisor: number;
  /** Empty when amounts are shown whole. */
  label: string;
}

const UNITS: readonly AxisUnit[] = [
  { divisor: 1_000_000_000_000, label: 'trillions' },
  { divisor: 1_000_000_000, label: 'billions' },
  { divisor: 1_000_000, label: 'millions' },
  { divisor: 1_000, label: 'thousands' },
];

/** The largest unit the axis maximum reaches. Chart geometry only, so plain numbers are fine. */
export function axisUnit(max: number): AxisUnit {
  return UNITS.find((unit) => Math.abs(max) >= unit.divisor) ?? { divisor: 1, label: '' };
}

export function axisCaption(currency: string, unit: AxisUnit): string {
  return unit.label ? `${currency} · ${unit.label}` : currency;
}

/** A tick in the axis unit, without trailing zeros: 2500000 in millions is "2.5". */
export function axisTick(value: number, unit: AxisUnit): string {
  const scaled = value / unit.divisor;
  return Math.abs(scaled) >= 1e6 ? scaled.toExponential(0) : String(Number(scaled.toFixed(2)));
}
