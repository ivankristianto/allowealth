import { expect, test } from 'bun:test';
import { factDifference, factText } from './facts';

test('facts read as money, time or their own words', () => {
  expect(factText({ label: 'a', amount: '1500000' }, 'IDR')).toBe('Rp1.500.000');
  expect(factText({ label: 'a', months: 18 }, 'IDR')).toBe('1 year 6 months');
  expect(factText({ label: 'a', months: 0 }, 'IDR')).toBe('0 months');
  expect(factText({ label: 'a', text: 'Never' }, 'IDR')).toBe('Never');
});

test('a difference keeps its sign and unit', () => {
  const money = (amount: string) => ({ label: 'a', amount });
  const time = (months: number) => ({ label: 'a', months });
  expect(factDifference(money('150'), money('100'), 'IDR')).toBe('+Rp50');
  expect(factDifference(money('100'), money('150'), 'IDR')).toBe('-Rp50');
  expect(factDifference(money('100'), money('100'), 'IDR')).toBe('Rp0');
  expect(factDifference(time(84), time(60), 'IDR')).toBe('+2 years');
  expect(factDifference(time(60), time(75), 'IDR')).toBe('-1 year 3 months');
  expect(factDifference(time(60), time(60), 'IDR')).toBe('0 months');
});

test('there is no difference against something that has no figure', () => {
  const time = { label: 'a', months: 12 };
  expect(factDifference(time, { label: 'a', text: 'Never' }, 'IDR')).toBeNull();
  expect(factDifference(time, undefined, 'IDR')).toBeNull();
});
