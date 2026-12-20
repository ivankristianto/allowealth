import { describe, expect, test } from 'bun:test';
import { groupPayoutAccounts } from './payout-accounts';

const account = (id: string, type: string, owner: string, account_class = 'liquid') => ({
  id,
  name: id,
  currency: 'IDR',
  type,
  account_class,
  created_by_user_id: owner,
});
const ACCOUNTS = [
  account('Bond B', 'bond', 'u1', 'non_liquid'),
  account('Wallet', 'e_wallet', 'u2'),
  account('Bank A', 'bank_account', 'u1'),
  account('Card', 'credit_card', 'u1', 'debt'),
  account('Old member bank', 'bank_account', 'gone'),
];
const ids = (groups: ReturnType<typeof groupPayoutAccounts>) =>
  groups.map((group) => [group.label, group.accounts.map((entry) => entry.id)]);

describe('groupPayoutAccounts', () => {
  test('groups by owner with everyday accounts first, and leaves debt out', () => {
    const owners = [
      { id: 'u1', name: 'Ayu' },
      { id: 'u2', name: 'Budi' },
    ];
    expect(ids(groupPayoutAccounts(ACCOUNTS, [], owners))).toEqual([
      ['Ayu', ['Bank A', 'Bond B']],
      ['Budi', ['Wallet']],
      ['Former members', ['Old member bank']],
    ]);
  });

  test('with one owner it groups by kind, and keeps a closed account a holding still names', () => {
    const holdings = [
      { payout_account_id: 'closed-1', payout_account_name: 'Old bank', currency: 'IDR' as const },
    ];
    expect(ids(groupPayoutAccounts(ACCOUNTS, holdings, [{ id: 'u1', name: 'Ayu' }]))).toEqual([
      ['Bank and cash', ['Bank A', 'Old member bank', 'Wallet']],
      ['Investments and other', ['Bond B']],
      ['Closed', ['closed-1']],
    ]);
  });
});
