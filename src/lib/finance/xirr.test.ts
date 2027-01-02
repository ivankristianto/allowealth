import { describe, expect, test } from 'bun:test';
import { percentString, XIRR_PERCENT_DECIMALS } from './money';
import { xirr } from './xirr';

function ratePercent(flows: Parameters<typeof xirr>[0]): string {
  const result = xirr(flows);
  if (result.status !== 'ok') throw new Error(`xirr failed: ${result.status}`);
  return percentString(result.rate.times(100), XIRR_PERCENT_DECIMALS);
}

describe('xirr', () => {
  test('reports no_cashflows for an empty list', () => {
    expect(xirr([])).toEqual({ status: 'no_cashflows', rate: null });
  });

  test('ignores zero amounts, so only zeros is still no_cashflows', () => {
    expect(xirr([{ date: '2025-01-01', amount: '0' }])).toEqual({
      status: 'no_cashflows',
      rate: null,
    });
  });

  test('reports insufficient_cashflows for a single cashflow', () => {
    expect(xirr([{ date: '2025-01-01', amount: '-1000' }]).status).toBe('insufficient_cashflows');
  });

  test('treats opposite flows that cancel on one date as no cashflows', () => {
    const result = xirr([
      { date: '2025-01-01', amount: '-1000' },
      { date: '2025-01-01', amount: '1000' },
    ]);
    expect(result.status).toBe('no_cashflows');
  });

  test('reports no_sign_change when money only goes in', () => {
    const result = xirr([
      { date: '2025-01-01', amount: '-1000' },
      { date: '2025-06-01', amount: '-500' },
    ]);
    expect(result).toEqual({ status: 'no_sign_change', rate: null });
  });

  test('reports no_sign_change when money only comes out', () => {
    const result = xirr([
      { date: '2025-01-01', amount: '1000' },
      { date: '2025-06-01', amount: '500' },
    ]);
    expect(result.status).toBe('no_sign_change');
  });

  test('two cashflows one year apart give the simple return', () => {
    expect(
      ratePercent([
        { date: '2025-01-01', amount: '-1000' },
        { date: '2026-01-01', amount: '1100' },
      ])
    ).toBe('10.0000');
  });

  test('a flat investment returns zero', () => {
    expect(
      ratePercent([
        { date: '2025-01-01', amount: '-1000' },
        { date: '2026-01-01', amount: '1000' },
      ])
    ).toBe('0.0000');
  });

  test('a loss gives a negative rate', () => {
    expect(
      ratePercent([
        { date: '2025-01-01', amount: '-1000' },
        { date: '2026-01-01', amount: '900' },
      ])
    ).toBe('-10.0000');
  });

  test('many cashflows match the spreadsheet XIRR reference value', () => {
    // The worked example from spreadsheet XIRR documentation: 37.3362535%
    expect(
      ratePercent([
        { date: '2008-01-01', amount: '-10000' },
        { date: '2008-03-01', amount: '2750' },
        { date: '2008-10-30', amount: '4250' },
        { date: '2009-02-15', amount: '3250' },
        { date: '2009-04-01', amount: '2750' },
      ])
    ).toBe('37.3363');
  });

  test('order of the input does not matter and same-day flows are netted', () => {
    const ordered = ratePercent([
      { date: '2024-01-15', amount: '-5000000' },
      { date: '2024-07-15', amount: '-5000000' },
      { date: '2025-01-15', amount: '11000000' },
    ]);
    const shuffled = ratePercent([
      { date: '2025-01-15', amount: '11000000' },
      { date: '2024-07-15', amount: '-2000000' },
      { date: '2024-01-15', amount: '-5000000' },
      { date: '2024-07-15', amount: '-3000000' },
    ]);
    expect(shuffled).toBe(ordered);
  });

  test('gives the same rate for IDR-sized and USD-sized cashflows of the same shape', () => {
    const usd = ratePercent([
      { date: '2024-01-01', amount: '-1000.25' },
      { date: '2024-09-01', amount: '-250.75' },
      { date: '2025-03-01', amount: '1400.10' },
    ]);
    const idr = ratePercent([
      { date: '2024-01-01', amount: '-16004000000' },
      { date: '2024-09-01', amount: '-4012000000' },
      { date: '2025-03-01', amount: '22401600000' },
    ]);
    expect(idr).toBe(usd);
  });

  test('reports not_converged when the rate is beyond the searched range', () => {
    const result = xirr([
      { date: '2025-01-01', amount: '-1' },
      { date: '2025-01-02', amount: '1000000000' },
    ]);
    expect(result).toEqual({ status: 'not_converged', rate: null });
  });

  test('falls back to bisection when Newton leaves the valid range', () => {
    // A near-total loss: the first Newton step from 10% jumps below -100%
    expect(
      ratePercent([
        { date: '2025-01-01', amount: '-1000' },
        { date: '2026-01-01', amount: '1' },
      ])
    ).toBe('-99.9000');
  });
});
