import type { Currency } from '@/lib/constants/currency';
import { formatMoneyString } from '@/lib/fire/format';
import type { CalculatorChart, ChartAmounts, SeriesTone } from './view';
import { termText } from './wording';

export interface ChartReading {
  name: string;
  note?: string;
  items: { text: string; tone?: SeriesTone; value: string | null }[];
}

export function monthTick(months: number): string {
  const years = Math.floor(months / 12);
  const rest = months % 12;
  if (rest === 0) return String(years);
  return [years && `${years}y`, `${rest}m`].filter(Boolean).join(' ');
}

function onMonths(
  from: readonly number[],
  amounts: ChartAmounts,
  to: readonly number[]
): ChartAmounts {
  const byMonth = new Map(from.map((month, index) => [month, amounts[index] ?? null]));
  return to.map((month) => byMonth.get(month) ?? null);
}

export function withKept(chart: CalculatorChart, kept?: CalculatorChart): CalculatorChart {
  if (!kept?.lineWhenKept) return chart;
  const elapsedMonths = [...new Set([...chart.elapsedMonths, ...kept.elapsedMonths])].sort(
    (left, right) => left - right
  );
  const align = (amounts: ChartAmounts) => onMonths(chart.elapsedMonths, amounts, elapsedMonths);
  return {
    elapsedMonths,
    series: [
      ...chart.series.map((one) => ({ ...one, amounts: align(one.amounts) })),
      {
        label: 'Kept',
        tone: 'kept',
        mark: 'line',
        amounts: onMonths(kept.elapsedMonths, kept.lineWhenKept, elapsedMonths),
      },
    ],
    total: chart.total && { ...chart.total, amounts: align(chart.total.amounts) },
    goal: chart.goal,
  };
}

export function restingIndex(chart: CalculatorChart, startAt: 'first' | 'last'): number {
  const current = chart.series.filter(({ tone }) => tone !== 'kept');
  const indexes = chart.elapsedMonths
    .map((_, index) => index)
    .filter((index) => current.some(({ amounts }) => amounts[index] !== null));
  return (startAt === 'last' ? indexes.at(-1) : indexes[0]) ?? 0;
}

export function readChart(chart: CalculatorChart, currency: Currency): ChartReading[] {
  const { goal } = chart;
  const bars = chart.series.filter(({ mark }) => mark === 'bar');
  const lines = chart.series.filter(({ mark }) => mark === 'line');
  const columns: { label: string; tone?: SeriesTone; amounts: ChartAmounts }[] = [
    ...bars,
    ...(chart.total ? [chart.total] : []),
    ...lines,
    ...(goal
      ? [
          {
            label: goal.label,
            tone: 'target' as const,
            amounts: chart.elapsedMonths.map(() => goal.amount),
          },
        ]
      : []),
  ];
  return chart.elapsedMonths.map((months, index) => ({
    name: months === 0 ? 'At the start' : `After ${termText(months)}`,
    ...(goal?.reached?.month === months && { note: goal.reached.label }),
    items: columns.map(({ label, tone, amounts }) => {
      const amount = amounts[index] ?? null;
      return { text: label, tone, value: amount && formatMoneyString(amount, currency) };
    }),
  }));
}
