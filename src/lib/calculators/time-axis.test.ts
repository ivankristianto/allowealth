import { describe, expect, test } from 'bun:test';
import { withKept } from './chart-reading';
import { timeAxis } from './time-axis';
import type { CalculatorChart } from './view';

const chart = (mark: 'bar' | 'line', elapsedMonths: number[]): CalculatorChart => ({
  elapsedMonths,
  series: [{ label: 'Balance', tone: 'balance', mark, amounts: elapsedMonths.map(() => '1') }],
  lineWhenKept: elapsedMonths.map(() => '1'),
});
const labels = (drawn: CalculatorChart) => timeAxis(drawn).ticks.map(({ label }) => label);

describe('time axis', () => {
  test('a line places a payoff between years by its months and ticks whole years', () => {
    const axis = timeAxis(chart('line', [0, 120, 133, 156, 180]));
    const width = (from: number, to: number) => axis.at(to) - axis.at(from);
    expect(width(120, 133) / width(0, 120)).toBeCloseTo(13 / 120);
    expect([axis.min, axis.max]).toEqual([0, 180]);
    expect(axis.ticks.map(({ value }) => value % 12)).toEqual(axis.ticks.map(() => 0));
    expect(axis.ticks.at(-1)).toEqual({ value: 180, label: '15' });
  });

  test('a line shorter than two years ticks its months', () => {
    expect(labels(chart('line', [0, 5]))).toEqual(['0', '1m', '2m', '3m', '4m', '5m']);
  });

  test('yearly bars keep one slot each, a last part-year included', () => {
    const axis = timeAxis(chart('bar', [12, 24, 30]));
    expect([12, 24, 30].map(axis.at)).toEqual([0, 1, 2]);
    expect([axis.min, axis.max]).toEqual([-0.5, 2.5]);
    expect(labels(chart('bar', [12, 24, 30]))).toEqual(['1', '2', '2y 6m']);
  });

  test('a kept line meets the bars at the same month and runs on by time', () => {
    const drawn = withKept(chart('bar', [12, 18]), chart('bar', [12, 24, 36, 48]));
    const axis = timeAxis(drawn);
    expect([12, 24, 36, 48].map(axis.at)).toEqual([0, 1.5, 2.5, 3.5]);
    expect(axis.max).toBe(4);
    expect(axis.ticks.map(({ label }) => label)).toEqual(['1', '1y 6m', '3', '4']);
  });

  test('a kept end inside a year falls between the bars', () => {
    const axis = timeAxis(withKept(chart('bar', [12, 24, 36]), chart('bar', [12, 18])));
    expect(axis.at(18)).toBe(0.5);
  });

  test('one month beside a kept ten years starts a year before the second', () => {
    const drawn = withKept(chart('bar', [1]), chart('bar', [12, 24]));
    expect(timeAxis(drawn).at(12)).toBeCloseTo(11 / 12);
    expect(timeAxis(drawn).at(24)).toBeCloseTo(23 / 12);
  });
});
