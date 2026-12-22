import { describe, expect, test } from 'bun:test';
import { savingsCalculator } from './savings-calculator';
import { blankValues, isAsked, withQuestionOf } from './scenario';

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
});
