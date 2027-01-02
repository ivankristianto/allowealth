import { describe, expect, it } from 'bun:test';
import { daysToGo, summarizeCategory } from './category-summary';

const expense = (spent: string, budgetLimit?: string | null) =>
  summarizeCategory({ type: 'expense', spent, budgetLimit, currency: 'IDR' });

describe('summarizeCategory', () => {
  it('splits the bar at the budget once spending passes it', () => {
    expect(expense('400000', '100000')).toEqual({
      amount: 'Rp300.000',
      words: 'over',
      detail: 'Rp400.000 spent of Rp100.000',
      status: 'danger',
      bar: { percent: 100, label: '400% used', limitAt: 25 },
    });
  });

  it('shows the used share within budget', () => {
    expect(expense('60000', '100000')).toEqual({
      amount: 'Rp40.000',
      words: 'left',
      detail: 'Rp60.000 spent of Rp100.000',
      status: 'ok',
      bar: { percent: 60, label: '60% used' },
    });
  });

  it('names the near-limit state in words', () => {
    const summary = expense('80000', '100000');
    expect(summary.status).toBe('warning');
    expect(summary.bar?.label).toBe('80% used, near limit');
  });

  it('reads exactly on budget as neither over nor left', () => {
    expect(expense('100000', '100000')).toMatchObject({
      words: 'On budget',
      detail: 'All of Rp100.000 spent',
      status: 'warning',
      bar: { percent: 100 },
    });
  });

  it('counts all spending on a zero budget as over', () => {
    expect(expense('50000', '0')).toMatchObject({
      amount: 'Rp50.000',
      words: 'over',
      status: 'danger',
      bar: null,
    });
  });

  it('keeps to the spending when there is no budget', () => {
    expect(expense('50000', null)).toMatchObject({
      amount: 'Rp50.000',
      words: 'spent',
      status: null,
      bar: null,
    });
    expect(expense('0')).toMatchObject({ words: 'Nothing spent', bar: null });
  });

  it('leaves the whole budget when nothing is spent', () => {
    expect(expense('0', '100000')).toMatchObject({
      amount: 'Rp100.000',
      words: 'left',
      bar: { percent: 0 },
    });
  });

  it('adds refunds beyond the spending to what is left, with an empty bar', () => {
    expect(expense('-20000', '100000')).toMatchObject({
      amount: 'Rp120.000',
      words: 'left',
      detail: 'Rp20.000 refunded on a budget of Rp100.000',
      bar: { percent: 0, label: 'Nothing used' },
    });
    expect(expense('-20000')).toMatchObject({ amount: 'Rp20.000', words: 'refunded' });
  });

  it('shows income as a total without a budget', () => {
    expect(
      summarizeCategory({ type: 'income', spent: '1250.5', budgetLimit: '10', currency: 'USD' })
    ).toEqual({ amount: '$1,250.50', words: '', detail: 'Total income', status: null, bar: null });
  });
});

describe('daysToGo', () => {
  it('counts the days left after today in the current month only', () => {
    expect(daysToGo('2028-02', '2028-02-10')).toBe(19);
    expect(daysToGo('2028-02', '2028-02-29')).toBe(0);
    expect(daysToGo('2028-01', '2028-02-10')).toBeNull();
    expect(daysToGo('2028', '2028-02-10')).toBeNull();
  });
});
