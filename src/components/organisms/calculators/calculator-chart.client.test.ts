import { describe, expect, test } from 'bun:test';
import type { CalculatorChart } from '@/lib/calculators/view';
import { readoutAt, withKeptLine } from './calculator-chart.client';
import { placeGoalLabels } from './calculator-goal.client';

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

  test('a kept value from another moment of the same year says when', () => {
    const partYear = chart(['110']);
    const drawn = withKeptLine(
      { ...partYear, points: [{ tick: '1', name: 'After 6 months' }] },
      chart(['105'])
    );
    const { name, items } = readoutAt(drawn, 0, 'USD');
    expect(name).toBe('After 6 months');
    expect(items.at(-1)!.text).toBe('Kept after 1 years');
  });

  test('a goal is read at every point, and the moment it is reached at its own', () => {
    const goal = { label: 'Target', amount: '121', reached: { index: 1, label: 'Dec 2031' } };
    const drawn = withKeptLine({ ...chart(['110', '121']), goal }, undefined);
    expect(readoutAt(drawn, 0, 'USD').items.at(-1)).toEqual({
      text: 'Target',
      tone: 'target',
      value: '$121',
    });
    expect(readoutAt(drawn, 1, 'USD').items.at(-1)).toEqual({ text: 'Dec 2031' });
  });

  test('without a kept scenario the chart is unchanged', () => {
    expect(withKeptLine(chart(['110']), undefined).series).toHaveLength(1);
  });
});

describe('labels on the goal line', () => {
  const area = { left: 40, right: 340 };

  test('the month sits over its mark and stays inside the chart', () => {
    expect(placeGoalLabels(area, 140, { x: 325, width: 60 })).toEqual({
      target: { left: 40, width: 140 },
      reached: { left: 280, width: 60 },
    });
  });

  test('the target moves to the end when the mark is near the start', () => {
    expect(placeGoalLabels(area, 140, { x: 80, width: 60 })).toEqual({
      target: { left: 200, width: 140 },
      reached: { left: 50, width: 60 },
    });
  });

  test('the target wins when both do not fit', () => {
    expect(placeGoalLabels(area, 200, { x: 190, width: 60 })).toEqual({
      target: { left: 40, width: 200 },
      reached: null,
    });
  });
});
