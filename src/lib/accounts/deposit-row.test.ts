import { describe, expect, it } from 'bun:test';
import type { DepositTerm } from '@/lib/contracts/time-deposit';
import {
  defaultInterestCategory,
  depositRowLabels,
  maturityAfter,
  termMonths,
} from './deposit-row';

const term = (overrides: Partial<DepositTerm> = {}): DepositTerm => ({
  account_id: 'deposit',
  rate_pct: '4.5000',
  frequency: 'at_maturity',
  purchase_date: '2026-12-21',
  maturity_date: '2027-03-21',
  days_left: 89,
  matured: false,
  maturity_interest: '1664384',
  interest_open: false,
  payout_account_id: null,
  ...overrides,
});

describe('deposit row labels', () => {
  it('counts down to a running term', () => {
    expect(depositRowLabels(term(), '2026-12-22')).toEqual({
      meta: '89 days left · 4.5%',
      terms: '4.5% · 21 Mar 2027',
      countdown: '89 days',
      matured: false,
    });
    expect(depositRowLabels(term({ days_left: 1 }), '2026-12-22').countdown).toBe('1 day');
  });

  it('flags a matured term', () => {
    const labels = depositRowLabels(
      term({ maturity_date: '2026-12-19', days_left: -3, matured: true }),
      '2026-12-22'
    );
    expect(labels).toMatchObject({ meta: 'Matured 19 Dec · 4.5%', countdown: 'Matured' });
  });
});

describe('deposit terms', () => {
  it('measures a term in whole months', () => {
    expect(termMonths(term())).toBe(3);
    expect(termMonths({ purchase_date: '2026-12-21', maturity_date: '2026-12-28' })).toBe(1);
  });

  it('keeps the day of the month, or the last day of a shorter month', () => {
    expect(maturityAfter('2026-12-21', 3)).toBe('2027-03-21');
    expect(maturityAfter('2027-01-31', 1)).toBe('2027-02-28');
  });

  it('prefers an interest category for the interest', () => {
    const categories = [
      { id: 'dividends', name: 'Dividends' },
      { id: 'interest', name: 'Deposit interest' },
    ];
    expect(defaultInterestCategory(categories)).toBe('interest');
    expect(defaultInterestCategory([{ id: 'only', name: 'Coupons' }])).toBe('only');
    expect(defaultInterestCategory([])).toBe('');
  });
});
