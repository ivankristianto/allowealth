import { describe, expect, it } from 'bun:test';
import type { PastMonthSpending } from '@/services/budget.service';
import { getLastMonthSpending, getPastSpendingChoices } from './past-spending';

const months: PastMonthSpending[] = [
  { year: 2031, month: 1, byCategory: { food: '310.40' } },
  { year: 2030, month: 12, byCategory: { food: '95' } },
  { year: 2030, month: 11, byCategory: { fun: '12' } },
];

describe('getPastSpendingChoices', () => {
  it('offers the average first, then each month from the newest', () => {
    expect(getPastSpendingChoices(months, 'food', 'USD')).toEqual([
      { label: 'Average of 3 months', amount: '135', text: '$135.00' },
      { label: 'January', amount: '310.40', text: '$310.40' },
      { label: 'December', amount: '95', text: '$95.00' },
      { label: 'November', amount: '0', text: '$0.00' },
    ]);
  });

  it('divides by the months the workspace has', () => {
    expect(getPastSpendingChoices(months.slice(0, 2), 'food', 'USD')[0]).toEqual({
      label: 'Average of 2 months',
      amount: '203',
      text: '$203.00',
    });
  });

  it('leaves out the average of a single month', () => {
    expect(getPastSpendingChoices(months.slice(0, 1), 'food', 'USD')).toEqual([
      { label: 'January', amount: '310.40', text: '$310.40' },
    ]);
  });

  it('leaves out a month that cannot be a budget but still averages it', () => {
    const refunded = [{ year: 2031, month: 1, byCategory: { food: '-25' } }, months[1]!];
    expect(getPastSpendingChoices(refunded, 'food', 'USD').map(({ amount }) => amount)).toEqual([
      '35',
      '95',
    ]);
  });

  it('offers nothing without history', () => {
    expect(getPastSpendingChoices([], 'food', 'USD')).toEqual([]);
  });
});

describe('getLastMonthSpending', () => {
  it('tells nothing spent from no history', () => {
    expect(getLastMonthSpending(months, 'food', 'USD')).toBe('$310.40');
    expect(getLastMonthSpending(months, 'rent', 'USD')).toBe('$0.00');
    expect(getLastMonthSpending([], 'food', 'USD')).toBeNull();
  });
});
