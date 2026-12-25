import { describe, expect, test } from 'bun:test';
import { findCreepingUp, lastFullMonths } from './creeping-up';

const MONTHS = lastFullMonths({ year: 2026, month: 12 });

const spending = (values: string[], id = 'food', name = id) =>
  values.map((value, index) => ({
    id,
    name,
    icon: 'utensils',
    color: 'bg-info',
    month: MONTHS[index],
    value,
  }));

const listed = (...values: string[]) =>
  findCreepingUp(spending(values), MONTHS).categories.map(({ id }) => id);

describe('lastFullMonths', () => {
  test('leaves out the running month', () => {
    expect(MONTHS).toEqual(['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
  });

  test('crosses the year border', () => {
    expect(lastFullMonths({ year: 2027, month: 2 })).toEqual([
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
      '2027-01',
    ]);
  });
});

describe('findCreepingUp', () => {
  test('leaves out a rise of exactly 10%', () => {
    expect(listed('100', '100', '100', '110', '110', '110')).toEqual([]);
    expect(listed('0.10', '0.10', '0.10', '0.11', '0.11', '0.11')).toEqual([]);
  });

  test('lists a rise one cent above 10%', () => {
    expect(listed('100', '100', '100', '110', '110', '110.01')).toEqual(['food']);
  });

  test('leaves out one expensive month', () => {
    expect(listed('100', '100', '100', '100', '900', '100')).toEqual([]);
  });

  test('leaves out a rise when one recent month is not above the earlier average', () => {
    expect(listed('90', '100', '110', '150', '100', '150')).toEqual([]);
    expect(listed('90', '100', '110', '150', '100.01', '150')).toEqual(['food']);
  });

  test('leaves out a category with no earlier spending', () => {
    expect(listed('0', '0', '0', '100', '100', '100')).toEqual([]);
  });

  test('leaves out a category whose refunds cancelled the earlier spending', () => {
    expect(listed('100', '-150', '0', '100', '100', '100')).toEqual([]);
  });

  test('counts a month without spending as zero', () => {
    const [first, , third, ...rest] = spending(['300', '0', '300', '250', '250', '250']);
    const [category] = findCreepingUp([first, third, ...rest], MONTHS).categories;
    expect(category.months[1]).toEqual({ month: '2026-07', value: '0' });
    expect(category.earlierAverage).toBe('200.00');
  });

  test('gives averages, the extra a month and the rise', () => {
    const [category] = findCreepingUp(
      spending(['1200000', '1100000', '1300000', '1400000', '1500000', '1600000']),
      MONTHS
    ).categories;
    expect(category).toMatchObject({
      earlierAverage: '1200000',
      recentAverage: '1500000',
      extraPerMonth: '300000',
      risePercent: '25',
    });
  });

  test('keeps amounts beyond the exact range of a float', () => {
    const [category] = findCreepingUp(
      spending([
        '900000000000000001',
        '900000000000000001',
        '900000000000000001',
        '1000000000000000003',
        '1000000000000000003',
        '1000000000000000003',
      ]),
      MONTHS
    ).categories;
    expect(category.extraPerMonth).toBe('100000000000000002');
  });

  test('puts the largest extra amount a month first', () => {
    const { categories } = findCreepingUp(
      [
        ...spending(['10', '10', '10', '30', '30', '30'], 'steep'),
        ...spending(['1000', '1000', '1000', '1200', '1200', '1200'], 'large'),
      ],
      MONTHS
    );
    expect(categories.map(({ id }) => id)).toEqual(['large', 'steep']);
  });
});
