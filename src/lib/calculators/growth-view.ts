import { addAmounts, subtractAmounts } from './plain-amount';
import type { GrowthYear } from './types';
import type { ChartPoint, ChartSeries } from './view';
import { termText } from './wording';

export interface GrowthSeries {
  points: ChartPoint[];
  series: [own: ChartSeries, growth: ChartSeries];
  closing: string[];
}

export function growthSeries(
  opening: string,
  yearly: readonly GrowthYear[],
  growthLabel: string
): GrowthSeries {
  let elapsed = 0;
  let putIn = opening;
  const own = yearly.map((year) => (putIn = addAmounts(putIn, year.deposits)));
  const closing = yearly.map((year) => year.closing);
  return {
    points: yearly.map((year) => ({
      tick: String(year.year),
      name: `After ${termText((elapsed += year.months))}`,
    })),
    series: [
      { label: 'Put in', tone: 'own', mark: 'bar', values: own },
      {
        label: growthLabel,
        tone: 'growth',
        mark: 'bar',
        values: closing.map((amount, index) => subtractAmounts(amount, own[index]!)),
      },
    ],
    closing,
  };
}

export function growthRows(
  opening: string,
  yearly: readonly GrowthYear[],
  money: (amount: string) => string
): string[][] {
  return [
    ['Start', money(opening), money('0'), money(opening)],
    ...yearly.map((year) => [
      year.months < 12 ? `${year.year} (${termText(year.months)})` : String(year.year),
      money(year.deposits),
      money(year.interest),
      money(year.closing),
    ]),
  ];
}
