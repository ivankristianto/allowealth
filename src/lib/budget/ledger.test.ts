import { describe, expect, it } from 'bun:test';
import {
  formatBudgetMoney,
  getBudgetAdvice,
  getBudgetBalance,
  getBudgetUsage,
  getRecurringExcess,
  needsBudgetReview,
} from './ledger';
import type { BudgetOverview } from '@/services/budget.service';

const category = (fields: Partial<BudgetOverview>): BudgetOverview => ({
  budget_id: 'budget',
  category_id: 'category',
  category_name: 'Groceries',
  category_type: 'expense',
  category_icon: 'tag',
  category_color: '#123456',
  percentage: '100',
  budget_amount: '6500000',
  spent_amount: '12431500',
  recurringTotal: '0',
  isRecurringOverBudget: false,
  balance: '-5931500',
  status: 'exceeded',
  percentage_used: 191.25,
  ...fields,
});

describe('Budget ledger presentation', () => {
  it('keeps overage separate from percent used', () => {
    expect(getBudgetBalance('6500000', '12431500')).toEqual({
      label: 'Overspent',
      amount: '5931500',
      overspent: true,
    });
    expect(getBudgetUsage('6500000', '12431500')).toBe(191.25);
  });

  it('does not divide by zero or call a break-even category overspent', () => {
    expect(getBudgetUsage('0', '12')).toBeNull();
    expect(getBudgetBalance('0', '12').label).toBe('Overspent');
    expect(getBudgetBalance('0', '0').label).toBe('Remaining');
    expect(getBudgetBalance('12', '12').label).toBe('On budget');
  });

  it('says exactly how far recurring bills pass the allocation, and nothing at the limit', () => {
    expect(getRecurringExcess('3750000', '2500000', 'IDR')).toBe('Rp1.250.000');
    expect(getRecurringExcess('12.99', '10.25', 'USD')).toBe('$2.74');
    expect(getRecurringExcess('2500000', '2500000', 'IDR')).toBeNull();
  });

  it('formats exact IDR even near the input limit', () => {
    expect(formatBudgetMoney('987654321234567.89', 'IDR')).toBe('Rp987.654.321.234.567,89');
    expect(formatBudgetMoney('987654321234567', 'IDR')).toBe('Rp987.654.321.234.567');
  });

  it('preserves a one-cent overage and non-IDR fractions at the input limit', () => {
    expect(getBudgetBalance('987654321234567.01', '987654321234567.02')).toEqual({
      label: 'Overspent',
      amount: '0.01',
      overspent: true,
    });
    expect(formatBudgetMoney('987654321234567.89', 'USD')).toBe('$987,654,321,234,567.89');
    expect(formatBudgetMoney('0.01', 'JPY')).toBe('¥0.01');
  });

  it('derives advice solely from the supplied month', () => {
    expect(getBudgetAdvice([], 'IDR')).toBeNull();
    expect(getBudgetAdvice([category({ status: 'warning', balance: '0' })], 'IDR')).toBeNull();
    expect(getBudgetAdvice([category({})], 'IDR')).toMatchObject({
      categoryName: 'Groceries',
      status: 'exceeded',
      amount: 'Rp5.931.500',
    });
  });

  it('keeps recurring-only warnings discoverable', () => {
    expect(needsBudgetReview(category({ status: 'ok', isRecurringOverBudget: true }))).toBe(true);
    expect(needsBudgetReview(category({ status: 'warning', balance: '0' }))).toBe(false);
  });
});
