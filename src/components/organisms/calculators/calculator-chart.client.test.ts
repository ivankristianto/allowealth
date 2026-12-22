import { describe, expect, test } from 'bun:test';
import type { CalculatorChart } from '@/lib/calculators/view';
import { readoutAt, withKeptLine } from './calculator-chart.client';

const chart = (closing: string[]): CalculatorChart => ({
  id: 'balance',
  title: 'Balance by year',
  points: closing.map((_, index) => ({ tick: `${index + 1}`, name: `After ${index + 1} years` })),
  series: [{ label: 'Put in', tone: 'own', mark: 'bar', values: closing.map(() => '100') }],
  total: { label: 'Balance', values: closing },
  keptLine: closing,
  startAt: 'last',
});

describe('reading a chart', () => {
  test('names the year and every value, the kept scenario last', () => {
    const drawn = withKeptLine(chart(['110', '121']), chart(['105', '110.25']));
    expect(readoutAt(drawn, 1, 'USD')).toEqual({
      name: 'After 2 years',
      items: [
        { text: 'Put in', tone: 'own', value: '$100' },
        { text: 'Balance', tone: undefined, value: '$121' },
        { text: 'Kept', tone: 'kept', value: '$110.25' },
      ],
    });
  });

  test('a longer kept scenario stretches the years and reads alone past the end', () => {
    const drawn = withKeptLine(chart(['110']), chart(['105', '110']));
    expect(drawn.points).toHaveLength(2);
    expect(readoutAt(drawn, 1, 'USD').items.map(({ text }) => text)).toEqual(['Kept']);
  });

  test('without a kept scenario the chart is unchanged', () => {
    expect(withKeptLine(chart(['110']), undefined).series).toHaveLength(1);
  });
});
