import { describe, expect, it } from 'bun:test';
import { formatExactCurrency } from '@/lib/formatting/currency';
import { fitFigureStyle, formatMoneyString, formatPercentString, formatRateString } from './format';

describe('formatMoneyString', () => {
  it('groups digits in the currency locale', () => {
    expect(formatMoneyString('19076908', 'IDR')).toBe('Rp19.076.908');
    expect(formatMoneyString('1234567.50', 'USD')).toBe('$1,234,567.50');
    expect(formatMoneyString('0', 'IDR')).toBe('Rp0');
  });

  it('puts the sign before the symbol and never shows a negative zero', () => {
    expect(formatMoneyString('-1500', 'IDR')).toBe('-Rp1.500');
    expect(formatMoneyString('-0.00', 'USD')).toBe('$0');
  });

  it('keeps digits a float would lose', () => {
    expect(formatMoneyString('9007199254740993', 'IDR')).toBe('Rp9.007.199.254.740.993');
  });

  for (const [amount, currency] of [
    ['228922900', 'IDR'],
    ['-4500.25', 'USD'],
    ['4500.00', 'USD'],
    ['0.10', 'USD'],
  ] as const) {
    it(`matches the server formatter for ${amount} ${currency}`, () => {
      expect(formatMoneyString(amount, currency)).toBe(formatExactCurrency(amount, currency));
    });
  }

  it('returns input it cannot read unchanged', () => {
    expect(formatMoneyString('n/a', 'IDR')).toBe('n/a');
  });
});

describe('formatRateString', () => {
  it('groups a rate and drops trailing zeros', () => {
    expect(formatRateString('16250', 'IDR')).toBe('16.250');
    expect(formatRateString('16250.500000', 'IDR')).toBe('16.250,5');
    expect(formatRateString('0.000062', 'USD')).toBe('0.000062');
  });
});

describe('formatPercentString', () => {
  it('shows one decimal by default', () => {
    expect(formatPercentString('42.56')).toBe('42.6%');
    expect(formatPercentString('-3.00')).toBe('-3.0%');
    expect(formatPercentString('8.21', 2)).toBe('8.21%');
  });
});

describe('fitFigureStyle', () => {
  it('caps the size and shrinks with the length of the figure', () => {
    expect(fitFigureStyle('56.8%', 1)).toBe('font-size: min(1rem, calc(100cqi / 3.10))');
    expect(fitFigureStyle('Rp999.999.999.999', 1)).toBe(
      'font-size: min(1rem, calc(100cqi / 10.54))'
    );
  });
});
