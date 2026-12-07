import { describe, expect, it } from 'bun:test';
import { ACCOUNT_TYPE_LABELS, getAccountTypeLabel } from './account';

describe('account type labels', () => {
  it('labels every account type the form offers', () => {
    expect(Object.keys(ACCOUNT_TYPE_LABELS).sort()).toEqual(
      [
        'bank_account',
        'bond',
        'cash',
        'credit_card',
        'crypto',
        'e_wallet',
        'loan',
        'mutual_fund',
        'other',
        'stock',
      ].sort()
    );
  });

  it('returns the display name for a type', () => {
    expect(getAccountTypeLabel('bank_account')).toBe('Bank Account');
    expect(getAccountTypeLabel('mutual_fund')).toBe('Mutual Fund');
    expect(getAccountTypeLabel('crypto')).toBe('Cryptocurrency');
    expect(getAccountTypeLabel('e_wallet')).toBe('E-Wallet');
  });
});
