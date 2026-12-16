import { CURRENCY_META, type Currency } from '@/lib/constants/currency';
import type { ForecastChartWindow, ForecastTimelinePoint } from './types';

export function forecastChartRanges(
  timeline: ForecastTimelinePoint[],
  window: ForecastChartWindow
) {
  const focused =
    window.endIndex >= window.startIndex
      ? timeline.slice(window.startIndex, window.endIndex + 1)
      : timeline;
  return {
    focused,
    history: focused.filter(
      (point) => window.latestActualKey && point.key <= window.latestActualKey
    ),
    projection: focused.filter(
      (point) => window.latestActualKey && point.key >= window.latestActualKey
    ),
  };
}

export function forecastPlot(values: (number | null)[][]) {
  const amounts = values.flatMap((series) => series.filter((value) => value !== null));
  const min = Math.min(0, ...amounts);
  const max = Math.max(0, ...amounts);
  const roughInterval = Math.max(1, (max - min) / 3);
  const order = 10 ** Math.floor(Math.log10(roughInterval));
  const interval = Math.ceil(roughInterval / order) * order;
  const lower = Math.floor(min / interval) * interval;
  const upper = Math.max(lower + interval, Math.ceil(max / interval) * interval);
  const y = (value: number) => (100 * (upper - value)) / (upper - lower);
  const x = (index: number) =>
    values[0].length <= 1 ? 50 : (100 * index) / (values[0].length - 1);
  const ticks = Array.from(
    { length: Math.round((upper - lower) / interval) + 1 },
    (_, index) => upper - index * interval
  );
  const paths = values.map((series) => {
    let connected = false;
    return series
      .map((value, index) => {
        if (value === null) {
          connected = false;
          return '';
        }
        const position = `${x(index)} ${y(value)}`;
        const command = connected ? `L${position}` : `M${position}h0`;
        connected = true;
        return command;
      })
      .join('');
  });
  return { x, y, ticks, paths };
}

const groups = new Map<Currency, string>();

export function forecastAmountGroups(amount: string, currency: Currency): string[] {
  let separator = groups.get(currency);
  if (separator === undefined) {
    separator =
      new Intl.NumberFormat(CURRENCY_META[currency].locale)
        .formatToParts(10000)
        .find((part) => part.type === 'group')?.value ?? '';
    groups.set(currency, separator);
  }
  if (!separator) return [amount];
  const parts = amount.split(separator);
  return parts.map((part, index) => (index < parts.length - 1 ? part + separator : part));
}
