import { describe, expect, it } from 'bun:test';
import { parsePastedAmount } from './pasted-amount';

describe('parsePastedAmount', () => {
  it('reads grouping in the currency notation', () => {
    expect(parsePastedAmount('1.234', 'IDR')).toBe('1234');
    expect(parsePastedAmount('1,234', 'USD')).toBe('1234');
    expect(parsePastedAmount('12,34,567.50', 'INR')).toBe('1234567.50');
    expect(parsePastedAmount('1,234,567.50', 'INR')).toBe('1234567.50');
  });

  it('reads amounts written in the opposite notation', () => {
    expect(parsePastedAmount('1,234.50', 'IDR')).toBe('1234.50');
    expect(parsePastedAmount('1.234,50', 'USD')).toBe('1234.50');
    expect(parsePastedAmount('1234.50', 'IDR')).toBe('1234.50');
    expect(parsePastedAmount(',50', 'IDR')).toBe('0.50');
  });

  it('reads amounts copied with their symbol or code, and zero', () => {
    expect(parsePastedAmount('Rp1.234.567,50', 'IDR')).toBe('1234567.50');
    expect(parsePastedAmount(' 1.234 IDR ', 'IDR')).toBe('1234');
    expect(parsePastedAmount('0', 'IDR')).toBe('0');
  });

  it('rejects malformed and negative amounts instead of rewriting them', () => {
    for (const value of [
      '',
      '.',
      ',',
      '1e3',
      '-100',
      '100-',
      '1..2',
      '1,2,3',
      '1.234,,50',
      '1.234,567.89',
    ]) {
      expect(parsePastedAmount(value, 'IDR')).toBeNull();
      expect(parsePastedAmount(value, 'USD')).toBeNull();
    }
  });
});
