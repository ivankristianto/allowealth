import { describe, expect, test } from 'bun:test';
import { reservedAmount, safeToSpend } from './sinking-funds';

const FUND = {
  target_amount: '12000000',
  monthly_allocation: '1000000',
  start_month: '2025-01',
};

describe('reservedAmount', () => {
  test('accrues one allocation per month, counting the start month', () => {
    expect(reservedAmount({ ...FUND, asOfMonth: '2025-01' }).toFixed()).toBe('1000000');
    expect(reservedAmount({ ...FUND, asOfMonth: '2025-06' }).toFixed()).toBe('6000000');
  });

  test('reserves nothing before the start month', () => {
    expect(reservedAmount({ ...FUND, asOfMonth: '2024-12' }).toFixed()).toBe('0');
  });

  test('stops at the target', () => {
    expect(reservedAmount({ ...FUND, asOfMonth: '2026-06' }).toFixed()).toBe('12000000');
  });

  test('spending from the linked category releases the reserve, which then refills', () => {
    expect(reservedAmount({ ...FUND, asOfMonth: '2025-12', spent: '12000000' }).toFixed()).toBe(
      '0'
    );
    expect(reservedAmount({ ...FUND, asOfMonth: '2026-02', spent: '12000000' }).toFixed()).toBe(
      '2000000'
    );
  });

  test('never goes negative when spending outruns the allocations', () => {
    expect(reservedAmount({ ...FUND, asOfMonth: '2025-03', spent: '9000000' }).toFixed()).toBe('0');
  });

  test('keeps cents for USD-sized funds', () => {
    const fund = { target_amount: '1000', monthly_allocation: '83.33', start_month: '2025-01' };
    expect(reservedAmount({ ...fund, asOfMonth: '2025-03' }).toFixed()).toBe('249.99');
  });
});

describe('safeToSpend', () => {
  test('is liquid cash minus what is reserved', () => {
    expect(safeToSpend('50000000', '18000000').toFixed()).toBe('32000000');
  });

  test('goes negative when buckets reserve more cash than there is', () => {
    expect(safeToSpend('5000000', '18000000').toFixed()).toBe('-13000000');
  });
});
