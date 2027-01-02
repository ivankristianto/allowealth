import { addAmounts, subtractAmounts } from './plain-amount';
import type { GrowthYear } from './types';
import type { ChartSeries } from './view';
import { termText } from './wording';

export interface GrowthSeries {
  elapsedMonths: number[];
  series: [own: ChartSeries, growth: ChartSeries];
  closing: string[];
}

export function yearEnds(yearly: readonly { months: number }[]): number[] {
  let elapsed = 0;
  return yearly.map((year) => (elapsed += year.months));
}

export function growthSeries(
  opening: string,
  yearly: readonly GrowthYear[],
  growthLabel: string
): GrowthSeries {
  let putIn = opening;
  const own = yearly.map((year) => (putIn = addAmounts(putIn, year.deposits)));
  const closing = yearly.map((year) => year.closing);
  return {
    elapsedMonths: yearEnds(yearly),
    series: [
      { label: 'Put in', tone: 'own', mark: 'bar', amounts: own },
      {
        label: growthLabel,
        tone: 'growth',
        mark: 'bar',
        amounts: closing.map((amount, index) => subtractAmounts(amount, own[index]!)),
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
