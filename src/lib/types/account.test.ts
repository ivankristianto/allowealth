import { describe, expect, it } from 'bun:test';
import { ACCOUNT_TYPE_LABELS, getAccountTypeLabel } from './account';

describe('account type labels', () => {
  it('labels every account type the form offers', () => {
    expect(ACCOUNT_TYPE_LABELS).toEqual({
      cash: 'Cash',
      bank_account: 'Bank Account',
      e_wallet: 'E-Wallet',
      mutual_fund: 'Mutual Fund',
      bond: 'Bond',
      crypto: 'Cryptocurrency',
      stock: 'Stock',
      gold: 'Gold',
      insurance_cash_value: 'Insurance Cash Value',
      retirement: 'Retirement',
      time_deposit: 'Time Deposit',
      other: 'Other',
      credit_card: 'Credit Card',
      loan: 'Loan',
    });
  });

  it('returns the display name for a type', () => {
    expect(getAccountTypeLabel('bank_account')).toBe('Bank Account');
    expect(getAccountTypeLabel('mutual_fund')).toBe('Mutual Fund');
    expect(getAccountTypeLabel('crypto')).toBe('Cryptocurrency');
    expect(getAccountTypeLabel('e_wallet')).toBe('E-Wallet');
  });
});
