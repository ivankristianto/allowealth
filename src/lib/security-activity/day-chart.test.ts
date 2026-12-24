import { describe, expect, test } from 'bun:test';
import { activityBars } from './day-chart';

const cutTotals = (totals: number[]) =>
  activityBars(totals.map((total, index) => ({ date: `day-${index}`, you: total, apps: 0 })))
    .filter((bar) => bar.isCut)
    .map((bar) => bar.total);

describe('activityBars', () => {
  const cases: Array<[string, number[], number[]]> = [
    ['one import day', [3, 18, 1700, 9], [1700]],
    ['two busy days', [3, 900, 1700, 9], [900, 1700]],
    ['two busy days of three', [900, 1700, 9], [900, 1700]],
    ['four busy days', [500, 520, 480, 510, 5, 3, 8, 6], [500, 520, 480, 510]],
    ['ordinary days', [1, 12, 30, 35, 5], []],
    ['a lone busy day', [0, 1700, 0], []],
    ['a steady climb', [40, 100, 160], []],
    ['exactly four times the next day', [10, 40], []],
    ['mostly busy days', [2, 500, 500, 500, 500], []],
    ['no activity', [0, 0], []],
  ];
  for (const [name, totals, expected] of cases) {
    test(name, () => {
      expect(cutTotals(totals)).toEqual(expected);
    });
  }

  test('draws ordinary days against each other and keeps the real number of a cut day', () => {
    const bars = activityBars([
      { date: 'a', you: 5, apps: 5 },
      { date: 'b', you: 0, apps: 20 },
      { date: 'c', you: 0, apps: 1700 },
    ]);

    expect(bars[0].height * 2).toBe(bars[1].height);
    expect(bars[2]).toMatchObject({ total: 1700, height: 100, isCut: true });
  });
});
