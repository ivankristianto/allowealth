import { describe, expect, test } from 'bun:test';
import { invertRates, latestRate, medianRate, resolveMonthlyRate, type MonthlyRate } from './fx';

const RATES: MonthlyRate[] = [
  { month: '2025-03', rate: '16400' },
  { month: '2025-01', rate: '16200' },
  { month: '2025-06', rate: '16300.5' },
];

describe('resolveMonthlyRate', () => {
  test('uses the stored rate of the month itself', () => {
    const resolved = resolveMonthlyRate(RATES, '2025-03', '15000');
    expect(resolved?.rate.toFixed()).toBe('16400');
    expect(resolved?.source).toBe('spot');
    expect(resolved?.source_month).toBe('2025-03');
  });

  test('falls back to the closest earlier month when the month is missing', () => {
    const resolved = resolveMonthlyRate(RATES, '2025-05', '15000');
    expect(resolved?.rate.toFixed()).toBe('16400');
    expect(resolved?.source).toBe('previous_month');
    expect(resolved?.source_month).toBe('2025-03');
  });

  test('falls back to the closest later month before the first stored month', () => {
    const resolved = resolveMonthlyRate(RATES, '2024-11', '15000');
    expect(resolved?.rate.toFixed()).toBe('16200');
    expect(resolved?.source).toBe('next_month');
    expect(resolved?.source_month).toBe('2025-01');
  });

  test('falls back to the workspace default only when nothing is stored', () => {
    const resolved = resolveMonthlyRate([], '2025-05', '15000');
    expect(resolved?.rate.toFixed()).toBe('15000');
    expect(resolved?.source).toBe('default');
    expect(resolved?.source_month).toBeNull();
  });

  test('returns null with no stored rate and no default', () => {
    expect(resolveMonthlyRate([], '2025-05')).toBeNull();
    expect(resolveMonthlyRate([], '2025-05', null)).toBeNull();
  });
});

describe('latestRate', () => {
  test('returns the newest stored month regardless of input order', () => {
    const latest = latestRate(RATES, '15000');
    expect(latest?.rate.toFixed()).toBe('16300.5');
    expect(latest?.source_month).toBe('2025-06');
  });

  test('ignores months after the as-of month', () => {
    expect(latestRate(RATES, null, '2025-04')?.source_month).toBe('2025-03');
  });

  test('falls back to the default, then to null', () => {
    expect(latestRate([], '15000')?.source).toBe('default');
    expect(latestRate([])).toBeNull();
  });
});

describe('medianRate', () => {
  test('odd count: the middle value', () => {
    const median = medianRate(RATES, '2025-06');
    expect(median?.rate.toFixed()).toBe('16300.5');
    expect(median?.months_used).toBe(3);
    expect(median?.source).toBe('median');
  });

  test('even count: the mean of the two middle values', () => {
    const median = medianRate([...RATES, { month: '2025-02', rate: '16000' }], '2025-06');
    expect(median?.rate.toFixed()).toBe('16250.25');
    expect(median?.months_used).toBe(4);
  });

  test('only counts the 12 months ending at the end month', () => {
    const rates: MonthlyRate[] = [
      { month: '2024-06', rate: '1' },
      { month: '2024-07', rate: '16000' },
      { month: '2025-06', rate: '16500' },
      { month: '2025-07', rate: '99999' },
    ];
    const median = medianRate(rates, '2025-06');
    expect(median?.months_used).toBe(2);
    expect(median?.rate.toFixed()).toBe('16250');
  });

  test('is not skewed by one outlier month', () => {
    const rates: MonthlyRate[] = [
      { month: '2025-01', rate: '16000' },
      { month: '2025-02', rate: '16100' },
      { month: '2025-03', rate: '25000' },
    ];
    expect(medianRate(rates, '2025-03')?.rate.toFixed()).toBe('16100');
  });

  test('falls back to the default with no stored month in the window', () => {
    const median = medianRate(RATES, '2023-06', '15000');
    expect(median).toMatchObject({ source: 'default', months_used: 0 });
    expect(median?.rate.toFixed()).toBe('15000');
    expect(medianRate(RATES, '2023-06')).toBeNull();
  });
});

describe('invertRates', () => {
  test('turns base→quote rates into quote→base rates that round-trip', () => {
    const [inverted] = invertRates([{ month: '2025-01', rate: '16000' }]);
    expect(inverted?.month).toBe('2025-01');
    expect(inverted?.rate).toBe('0.0000625');
  });
});
