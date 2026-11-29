import { describe, expect, it } from 'bun:test';
import { formatCurrency, formatPercentage } from '@/lib/formatting';

describe('currency formatting', () => {
  it('formats IDR with dot thousands and 2 decimals', () => {
    expect(formatCurrency(150000, 'IDR')).toBe('Rp150.000,00');
    expect(formatCurrency('150000', 'IDR')).toBe('Rp150.000,00');
  });

  it('formats USD with comma thousands and 2 decimals', () => {
    expect(formatCurrency(2500, 'USD')).toBe('$2,500.00');
    expect(formatCurrency('1234.56', 'USD')).toBe('$1,234.56');
  });

  it('places negative sign before symbol', () => {
    expect(formatCurrency(-150000, 'IDR')).toBe('-Rp150.000,00');
    expect(formatCurrency(-2500, 'USD')).toBe('-$2,500.00');
  });

  it('handles invalid numeric inputs as zero', () => {
    expect(formatCurrency(Number.NaN, 'IDR')).toBe('Rp0,00');
    expect(formatCurrency(Number.POSITIVE_INFINITY, 'USD')).toBe('$0.00');
  });

  it('drops a zero fraction only when asked', () => {
    expect(formatCurrency(48529101, 'IDR', { trimZeroFraction: true })).toBe('Rp48.529.101');
    expect(formatCurrency(-2500, 'USD', { trimZeroFraction: true })).toBe('-$2,500');
    expect(formatCurrency(0, 'IDR', { trimZeroFraction: true })).toBe('Rp0');
  });

  it('keeps a non-zero fraction when trimming', () => {
    expect(formatCurrency(1500.5, 'IDR', { trimZeroFraction: true })).toBe('Rp1.500,50');
    expect(formatCurrency('1234.56', 'USD', { trimZeroFraction: true })).toBe('$1,234.56');
  });

  it('formats newly supported currencies', () => {
    expect(formatCurrency(1000, 'EUR')).toBe('€1.000,00');
  });
});

describe('percentage formatting', () => {
  it('formats percentages with fixed decimals', () => {
    expect(formatPercentage(85.5, 2)).toBe('85.50%');
  });
});
