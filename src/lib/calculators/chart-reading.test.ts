import { describe, expect, test } from 'bun:test';
import { monthTick, readChart, restingIndex, withKept } from './chart-reading';
import type { CalculatorChart } from './view';

const chart = (elapsedMonths: number[], closing: string[]): CalculatorChart => ({
  elapsedMonths,
  series: [{ label: 'Put in', tone: 'own', mark: 'bar', amounts: closing.map(() => '100') }],
  total: { label: 'Balance', amounts: closing },
  lineWhenKept: closing,
});

describe('reading a chart', () => {
  test('joins the kept scenario by elapsed month and leaves gaps between', () => {
    const drawn = withKept(chart([1], ['101']), chart([12, 24], ['110', '121']));
    expect(drawn.elapsedMonths).toEqual([1, 12, 24]);
    expect(readChart(drawn, 'USD')).toEqual([
      {
        name: 'After 1 month',
        items: [
          { text: 'Put in', tone: 'own', value: '$100' },
          { text: 'Balance', tone: undefined, value: '$101' },
          { text: 'Kept', tone: 'kept', value: null },
        ],
      },
      {
        name: 'After 1 year',
        items: [
          { text: 'Put in', tone: 'own', value: null },
          { text: 'Balance', tone: undefined, value: null },
          { text: 'Kept', tone: 'kept', value: '$110' },
        ],
      },
      {
        name: 'After 2 years',
        items: [
          { text: 'Put in', tone: 'own', value: null },
          { text: 'Balance', tone: undefined, value: null },
          { text: 'Kept', tone: 'kept', value: '$121' },
        ],
      },
    ]);
  });

  test('shared months line up and a last part-year keeps its place', () => {
    const drawn = withKept(chart([12, 18], ['110', '115']), chart([12, 24], ['105', '111']));
    expect(drawn.elapsedMonths).toEqual([12, 18, 24]);
    expect(drawn.series.at(-1)!.amounts).toEqual(['105', null, '111']);
    expect(drawn.total!.amounts).toEqual(['110', '115', null]);
  });

  test('rests on the current scenario when the kept one runs longer or starts earlier', () => {
    const shorter = withKept(
      chart([12, 24], ['1', '2']),
      chart([6, 12, 24, 36], ['1', '2', '3', '4'])
    );
    expect(shorter.elapsedMonths[restingIndex(shorter, 'last')]).toBe(24);
    expect(shorter.elapsedMonths[restingIndex(shorter, 'first')]).toBe(12);
  });

  test('without a kept scenario the chart is unchanged', () => {
    const alone = chart([12], ['110']);
    expect(withKept(alone, undefined)).toBe(alone);
  });

  test('a goal is read at every point, and its note only in the month it is reached', () => {
    const goal = {
      label: 'Target',
      amount: '121',
      reached: { month: 24, label: 'Reached Dec 2028' },
    };
    const drawn = withKept({ ...chart([12, 24], ['110', '121']), goal }, chart([6], ['121']));
    const readings = readChart(drawn, 'USD');
    expect(readings.map(({ items }) => items.at(-1))).toEqual(
      readings.map(() => ({ text: 'Target', tone: 'target', value: '$121' }))
    );
    expect(readings.map(({ note }) => note)).toEqual([undefined, undefined, 'Reached Dec 2028']);
  });

  test('axis ticks tell a part-year from a full one', () => {
    expect([0, 1, 12, 18, 120].map(monthTick)).toEqual(['0', '1m', '1', '1y 6m', '10']);
  });
});
