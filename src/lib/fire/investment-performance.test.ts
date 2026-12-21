import { describe, expect, test } from 'bun:test';
import { performanceFigures } from './investment-performance';

const tracked = {
  net_invested: '15000000',
  current_value: '16000000',
  unrealized_gain: '1000000',
  unrealized_gain_pct: '6.67',
  xirr_pct: '9.1234',
  xirr_status: 'ok' as const,
};

describe('performanceFigures', () => {
  test('a tracked holding shows its signed gain and XIRR', () => {
    expect(performanceFigures(tracked, 'IDR')).toEqual({
      costBasis: 'Rp15.000.000',
      marketValue: 'Rp16.000.000',
      gain: { amount: '+Rp1.000.000', pct: '+6.67%', tone: 'gain' },
      xirr: { text: '+9.12%', computed: true },
    });
  });

  test('a loss keeps its minus sign and loss tone', () => {
    const figures = performanceFigures(
      {
        ...tracked,
        unrealized_gain: '-149.75',
        unrealized_gain_pct: '-14.98',
        xirr_pct: '-15.0000',
      },
      'USD'
    );
    expect(figures.gain).toEqual({ amount: '-$149.75', pct: '-14.98%', tone: 'loss' });
    expect(figures.xirr.text).toBe('-15.00%');
  });

  test('an opening balance alone shows the basis with no gain and no XIRR figure', () => {
    const figures = performanceFigures(
      {
        ...tracked,
        unrealized_gain: null,
        unrealized_gain_pct: null,
        xirr_pct: null,
        xirr_status: 'opening_balance_only',
      },
      'IDR'
    );
    expect(figures.costBasis).toBe('Rp15.000.000');
    expect(figures.gain).toBeNull();
    expect(figures.xirr).toEqual({ text: 'Not tracked', computed: false });
  });
});
