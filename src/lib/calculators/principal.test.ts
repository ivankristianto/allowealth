import { describe, expect, test } from 'bun:test';
import { canFormatPrincipal } from './principal';

describe('calculator principal text', () => {
  for (const value of ['100', '0', '1.234,50', '1,234.50', '1.234.5670', '1,234,', '-', '']) {
    test(`preserves valid or in-progress input "${value}"`, () => {
      expect(canFormatPrincipal(value)).toBe(true);
    });
  }

  for (const value of ['1e3', '100-', '1..2', '1,2,3', '1.234,,50']) {
    test(`leaves malformed input "${value}" for inline validation`, () => {
      expect(canFormatPrincipal(value)).toBe(false);
    });
  }
});
