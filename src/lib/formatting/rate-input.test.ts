import { describe, expect, test } from 'bun:test';
import { formatRateForDisplay, formatRateForTyping, plainRate, rateError } from './rate-input';

describe('rate input', () => {
  test('letters are dropped as they are typed, digits and one separator stay', () => {
    expect(formatRateForTyping('ssss', 'IDR')).toBe('');
    expect(formatRateForTyping('6a,2b5', 'IDR')).toBe('6,25');
    expect(formatRateForTyping('6.25', 'IDR')).toBe('6,25');
    expect(formatRateForTyping('6,25', 'USD')).toBe('6.25');
    expect(formatRateForTyping('.6,25', 'IDR')).toBe('6,25');
    expect(formatRateForTyping('6,2,', 'IDR')).toBe('62,');
    expect(formatRateForTyping(',5', 'IDR')).toBe('0,5');
    expect(formatRateForTyping('6,123456', 'IDR')).toBe('6,1234');
    expect(formatRateForTyping('00,5', 'IDR')).toBe('0,5');
    expect(formatRateForTyping('07', 'IDR')).toBe('7');
  });

  test('a stored rate shows in the locale form and saves back unchanged', () => {
    const shown = formatRateForDisplay('6.125', 'IDR');
    expect(shown).toBe('6,125');
    expect(plainRate(shown)).toBe('6.125');
    expect(plainRate(formatRateForDisplay('7', 'IDR'))).toBe('7');
  });

  test('a rate the API would refuse gets a message in the locale form', () => {
    expect(rateError('6.25', 'IDR')).toBeNull();
    expect(rateError('6.', 'IDR')).toContain('for example 6,25');
    expect(rateError('100', 'USD')).toContain('for example 6.25');
  });
});
