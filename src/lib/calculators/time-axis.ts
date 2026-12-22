import { monthTick } from './chart-reading';
import type { CalculatorChart } from './view';

const MIN_TICK_GAP = 0.75;

export interface TimeAxis {
  hasBars: boolean;
  min: number;
  max: number;
  at: (month: number) => number;
  ticks: { value: number; label: string }[];
}

function monthsWithBars({ elapsedMonths, series }: CalculatorChart): number[] {
  const bars = series.filter(({ mark }) => mark === 'bar');
  return elapsedMonths.filter((_, index) => bars.some(({ amounts }) => amounts[index] !== null));
}

function wholeYears(from: number, to: number): number[] {
  const first = Math.ceil(from / 12);
  const count = Math.max(Math.floor(to / 12) - first + 1, 0);
  return Array.from({ length: count }, (_, index) => (first + index) * 12);
}

function lineAxis(first: number, last: number): TimeAxis {
  const years = wholeYears(first, last);
  const months =
    years.length > 1
      ? years
      : Array.from({ length: last - first + 1 }, (_, index) => first + index);
  const single = first === last;
  return {
    hasBars: false,
    min: single ? first - 1 : first,
    max: single ? last + 1 : last,
    at: (month) => month,
    ticks: months.map((month) => ({ value: month, label: monthTick(month) })),
  };
}

function barAxis(bars: readonly number[], first: number, last: number): TimeAxis {
  const firstBar = bars[0]!;
  const lastBar = bars.at(-1)!;
  const at = (month: number) => {
    if (month <= firstBar) return (month - firstBar) / 12;
    if (month >= lastBar) return bars.length - 1 + (month - lastBar) / 12;
    const next = bars.findIndex((bar) => bar >= month);
    const before = bars[next - 1]!;
    return next - 1 + (month - before) / (bars[next]! - before);
  };
  const beyond = wholeYears(lastBar + 1, last).filter(
    (month) => at(month) - at(lastBar) >= MIN_TICK_GAP
  );
  return {
    hasBars: true,
    min: at(Math.min(first, firstBar)) - 0.5,
    max: at(Math.max(last, lastBar)) + 0.5,
    at,
    ticks: [...bars, ...beyond].map((month) => ({ value: at(month), label: monthTick(month) })),
  };
}

export function timeAxis(chart: CalculatorChart): TimeAxis {
  const first = chart.elapsedMonths[0] ?? 0;
  const last = chart.elapsedMonths.at(-1) ?? 0;
  const bars = monthsWithBars(chart);
  return bars.length > 0 ? barAxis(bars, first, last) : lineAxis(first, last);
}
