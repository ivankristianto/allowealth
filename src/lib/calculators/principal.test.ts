import { describe, expect, test } from 'bun:test';
import { parseCalculatorPrincipal } from './principal';

describe('calculator principal text', () => {
  test('uses the workspace format to resolve ambiguous grouping', () => {
    expect(parseCalculatorPrincipal('1.234', 'IDR')).toBe(1234);
    expect(parseCalculatorPrincipal('1,234', 'USD')).toBe(1234);
    expect(parseCalculatorPrincipal('12,34,567.50', 'INR')).toBe(1_234_567.5);
    expect(parseCalculatorPrincipal('1,234,567.50', 'INR')).toBe(1_234_567.5);
  });

  test('preserves the full value of a valid amount pasted from another locale', () => {
    expect(parseCalculatorPrincipal('1,234.50', 'IDR')).toBe(1234.5);
    expect(parseCalculatorPrincipal('1.234,50', 'USD')).toBe(1234.5);
    expect(parseCalculatorPrincipal('1234.50', 'IDR')).toBe(1234.5);
    expect(parseCalculatorPrincipal(',50', 'IDR')).toBe(0.5);
  });

  test('preserves zero and the sign for the calculator range check', () => {
    expect(parseCalculatorPrincipal('0', 'IDR')).toBe(0);
    expect(parseCalculatorPrincipal(' -100 ', 'USD')).toBe(-100);
  });

  for (const value of ['', '.', ',', '1e3', '100-', '1..2', '1,2,3', '1.234,,50', '1.234,567.89']) {
    test(`rejects malformed input "${value}"`, () => {
      expect(parseCalculatorPrincipal(value, 'IDR')).toBeNull();
      expect(parseCalculatorPrincipal(value, 'USD')).toBeNull();
    });
  }
});
