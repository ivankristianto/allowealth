import { describe, expect, test } from 'bun:test';
import { savingsCalculator } from './savings-calculator';
import { blankValues, isAsked, showsOwnValues, withQuestionOf } from './scenario';

describe('a calculator with two questions', () => {
  const values = { ...savingsCalculator.example('IDR'), question: 'time' };

  test('asks only for the fields of the chosen question', () => {
    expect(isAsked(savingsCalculator, 'monthly', values)).toBe(true);
    expect(isAsked(savingsCalculator, 'months', values)).toBe(false);
    expect(isAsked(savingsCalculator, 'target', values)).toBe(true);
  });

  test('an emptied form keeps the question', () => {
    const blank = blankValues(savingsCalculator);
    expect(withQuestionOf(savingsCalculator, blank, values)).toEqual({
      ...blank,
      question: 'time',
    });
  });

  test('own values count only while their field shows', () => {
    const amount = { ...values, question: 'amount' };
    expect(showsOwnValues(savingsCalculator, amount, ['months'])).toBe(true);
    expect(showsOwnValues(savingsCalculator, values, ['months'])).toBe(false);
    expect(showsOwnValues(savingsCalculator, values, ['months', 'saved'])).toBe(true);
    expect(showsOwnValues(savingsCalculator, values, ['question'])).toBe(false);
  });
});
