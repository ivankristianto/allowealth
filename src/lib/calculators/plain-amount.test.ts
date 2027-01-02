import { describe, expect, test } from 'bun:test';
import { addAmounts, isAmountAbove, isZeroAmount, subtractAmounts } from './plain-amount';

describe('plain amounts', () => {
  test('adds and subtracts without losing cents a float would drop', () => {
    expect(addAmounts('9007199254740993.01', '0.02')).toBe('9007199254740993.03');
    expect(addAmounts('0.1', '0.25')).toBe('0.35');
    expect(subtractAmounts('100', '100.5')).toBe('-0.5');
    expect(subtractAmounts('5', '7')).toBe('-2');
  });

  test('compares and spots zero in any notation', () => {
    expect(isZeroAmount('')).toBe(true);
    expect(isZeroAmount('0.00')).toBe(true);
    expect(isZeroAmount('0.01')).toBe(false);
    expect(isAmountAbove('1000000000000', '1000000000000')).toBe(false);
    expect(isAmountAbove('1000000000000.01', '1000000000000')).toBe(true);
  });
});
