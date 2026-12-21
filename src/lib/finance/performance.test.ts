import { describe, expect, test } from 'bun:test';
import { computePerformance } from './performance';

describe('computePerformance', () => {
  test('net invested is contributions minus withdrawals, and the gain is value above it', () => {
    const result = computePerformance(
      [
        { date: '2024-01-01', type: 'contribution', amount: '10000000' },
        { date: '2024-07-01', type: 'contribution', amount: '5000000' },
        { date: '2024-10-01', type: 'withdrawal', amount: '2000000' },
      ],
      '14950000',
      '2025-01-01'
    );

    expect(result.net_invested.toFixed()).toBe('13000000');
    expect(result.unrealized_gain?.toFixed()).toBe('1950000');
    expect(result.unrealized_gain_pct?.toFixed(2)).toBe('15.00');
    expect(result.xirr.status).toBe('ok');
  });

  test('XIRR weights the timing of money, unlike the simple gain percentage', () => {
    const early = computePerformance(
      [{ date: '2024-01-01', type: 'contribution', amount: '1000' }],
      '1100',
      '2025-01-01'
    );
    const late = computePerformance(
      [{ date: '2024-07-02', type: 'contribution', amount: '1000' }],
      '1100',
      '2025-01-01'
    );

    expect(early.unrealized_gain_pct?.toFixed(2)).toBe(late.unrealized_gain_pct?.toFixed(2));
    expect(early.xirr.status === 'ok' && early.xirr.rate.times(100).toFixed(2)).toBe('9.97');
    expect(late.xirr.status === 'ok' && late.xirr.rate.times(100).toFixed(2)).toBe('20.94');
  });

  test('a holding with no recorded flows has no cost basis and no XIRR', () => {
    const result = computePerformance([], '5000000', '2025-01-01');
    expect(result.net_invested.toFixed()).toBe('0');
    expect(result.unrealized_gain_pct).toBeNull();
    expect(result.xirr).toEqual({ status: 'no_cashflows', rate: null });
  });

  test('a loss gives a negative gain and a negative XIRR', () => {
    const result = computePerformance(
      [{ date: '2024-01-01', type: 'contribution', amount: '1000.00' }],
      '850.25',
      '2025-01-01'
    );
    expect(result.unrealized_gain?.toFixed()).toBe('-149.75');
    expect(result.xirr.status === 'ok' && result.xirr.rate.isNegative()).toBe(true);
  });

  test('a contribution on the valuation date has no time span to annualize', () => {
    const result = computePerformance(
      [{ date: '2025-01-01', type: 'contribution', amount: '1000' }],
      '1000',
      '2025-01-01'
    );
    expect(result.xirr.status).toBe('no_cashflows');
  });

  test('a fully withdrawn holding worth nothing still reports its realized return', () => {
    const result = computePerformance(
      [
        { date: '2024-01-01', type: 'contribution', amount: '1000' },
        { date: '2025-01-01', type: 'withdrawal', amount: '1200' },
      ],
      '0',
      '2025-06-01'
    );
    expect(result.net_invested.toFixed()).toBe('-200');
    expect(result.unrealized_gain_pct).toBeNull();
    expect(result.xirr.status === 'ok' && result.xirr.rate.times(100).toFixed(2)).toBe('19.94');
  });

  test('an opening balance alone is a cost basis but gives no gain and no XIRR', () => {
    const result = computePerformance(
      [{ date: '2024-01-01', type: 'contribution', amount: '1000' }],
      '1500',
      '2025-01-01',
      { flowsRecorded: false }
    );
    expect(result.net_invested.toFixed()).toBe('1000');
    expect(result.current_value.toFixed()).toBe('1500');
    expect(result.unrealized_gain).toBeNull();
    expect(result.unrealized_gain_pct).toBeNull();
    expect(result.xirr).toEqual({ status: 'opening_balance_only', rate: null });
  });

  test('a holding with neither an opening balance nor flows reports no cashflows', () => {
    const result = computePerformance([], '0', '2025-01-01', { flowsRecorded: false });
    expect(result.unrealized_gain).toBeNull();
    expect(result.xirr).toEqual({ status: 'no_cashflows', rate: null });
  });
});
