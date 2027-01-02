import { describe, expect, test } from 'bun:test';
import { historyLineView } from './history-line';

const JANUARY = { year: 2027, month: 1 };
const line = (values: string[], account_class = 'liquid') =>
  historyLineView({ lastMonth: JANUARY, values }, { currency: 'USD', account_class });

describe('historyLineView', () => {
  test('a higher last month is up, with the change, its share and the months it spans', () => {
    expect(line(['11400', '11200', '12800'])).toMatchObject({
      isUp: true,
      text: 'up $1,400 in 3 months',
      change: '▲ $1,400 (12.3%)',
      firstMonth: 'Nov 2026',
      lastMonth: 'Jan 2027',
      points: '2,17 36,19 70,3',
      end: { x: 70, y: 3 },
    });
  });

  test('a lower or equal last month is not up', () => {
    expect(line(['25400', '23900'])).toMatchObject({
      isUp: false,
      text: 'down $1,500 in 2 months',
    });
    expect(line(['200', '150', '200'])).toMatchObject({
      isUp: false,
      text: 'no change in 3 months',
      change: 'No change',
    });
  });

  test('a flat line runs through the middle', () => {
    expect(line(['200', '200'])?.points).toBe('2,11 70,11');
  });

  test('a smaller debt goes up and a larger debt goes down', () => {
    const paidOff = line(['9000', '3000'], 'debt');
    expect(paidOff).toMatchObject({
      isUp: true,
      text: 'owes $6,000 less than 2 months ago',
      change: 'Owes $6,000 less',
      points: '2,19 70,3',
    });
    expect(line(['3000', '9000'], 'debt')).toMatchObject({
      isUp: false,
      text: 'owes $6,000 more than 2 months ago',
    });
  });

  test('a share is left out when the first month was zero or below', () => {
    expect(line(['0', '500'])?.change).toBe('▲ $500');
    expect(line(['-100', '500'])?.change).toBe('▲ $600');
  });

  test('one month or none has no line', () => {
    expect(line(['500'])).toBeNull();
    expect(line([])).toBeNull();
    expect(historyLineView(undefined, { currency: 'USD', account_class: 'liquid' })).toBeNull();
  });
});
