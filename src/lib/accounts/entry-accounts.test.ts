import { describe, expect, test } from 'bun:test';
import { accountsForEntry } from './entry-accounts';

const ACCOUNTS = [
  { id: 'bank', type: 'bank_account', account_class: 'liquid' },
  { id: 'wallet', type: 'e_wallet', account_class: 'liquid' },
  { id: 'card', type: 'credit_card', account_class: 'debt' },
  { id: 'loan', type: 'loan', account_class: 'debt' },
  { id: 'bond', type: 'bond', account_class: 'non_liquid' },
  { id: 'fund', type: 'mutual_fund', account_class: 'non_liquid' },
  { id: 'deposit', type: 'other', account_class: 'non_liquid' },
  { id: 'term', type: 'time_deposit', account_class: 'non_liquid' },
];
const ids = (type: 'expense' | 'income') => accountsForEntry(ACCOUNTS, type).map((a) => a.id);

describe('accountsForEntry', () => {
  test('an expense can come from a liquid account or a credit card, never a bond', () => {
    expect(ids('expense')).toEqual(['bank', 'wallet', 'card']);
  });

  test('income lands in liquid accounts only', () => {
    expect(ids('income')).toEqual(['bank', 'wallet']);
  });
});
