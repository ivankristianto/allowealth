import { describe, expect, test } from 'bun:test';
import type { NextHoldingPayment } from '@/lib/contracts/schedule';
import { holdingListRow } from './holding-rows';

const payment: NextHoldingPayment = {
  account_id: 'acc_bond',
  name: 'Sample Bond',
  owner_name: 'Member A',
  instrument_group: 'government_bond',
  currency: 'USD',
  month: '2027-01',
  state: 'upcoming',
  recordable: false,
  amount: '125.5',
  source: 'computed',
  estimated_date: '2027-01-15',
  estimated_date_source: 'terms',
  default_date: '2027-01-15',
  matures: false,
  principal: '10000',
  converted: '2000000',
  landing_account: { id: 'acc_bank', name: 'Sample Bank' },
  category: null,
  frequency: 'quarterly',
};

describe('holdingListRow', () => {
  test('names the cadence, the next payment and the account it pays into', () => {
    const row = holdingListRow(payment, 'IDR', false);
    expect(row).toMatchObject({
      details: 'Pays into Sample Bank',
      cadence: 'Every 3 months',
      next: 'Next January 2027, expected 15 Jan',
      href: '/schedule?year=2027&m=2027-01#schedule-row-acc_bond',
    });
    expect(row.amount).toContain('125.50');
    expect(row.converted).not.toBeNull();
  });

  test('shows the owner when asked, and says when no payout account is known', () => {
    const row = holdingListRow(
      { ...payment, landing_account: null, frequency: 'manual', estimated_date: null },
      'IDR',
      true
    );
    expect(row).toMatchObject({
      details: 'Member A · Payout account not set',
      cadence: null,
      next: 'Next January 2027',
    });
  });

  test('last month still open reads as not received', () => {
    const row = holdingListRow({ ...payment, month: '2026-11', state: 'overdue' }, 'IDR', false);
    expect(row).toMatchObject({ next: 'November 2026 not received', overdue: true });
  });
});
