import { describe, expect, it } from 'bun:test';
import {
  accountSheetData,
  buildAccountRow,
  formatAccountBalance,
  formatUpdatedDate,
} from './account-row';
import { MINUS_SIGN } from './transaction-row';

const account = {
  id: 'acc-1',
  name: 'BCA - 2332',
  type: 'bank_account' as const,
  account_class: 'liquid' as const,
  balance: '18450000.00',
  currency: 'IDR' as const,
  last_updated: new Date(2026, 11, 10, 23, 33),
};

describe('formatAccountBalance', () => {
  it('drops a zero fraction and keeps a real one', () => {
    expect(formatAccountBalance(18450000, 'IDR', false)).toBe('Rp18.450.000');
    expect(formatAccountBalance(4500.5, 'USD', false)).toBe('$4,500.50');
  });

  it('gives debts a true minus sign, whatever sign the stored balance has', () => {
    expect(formatAccountBalance(431700000, 'IDR', true)).toBe(`${MINUS_SIGN}Rp431.700.000`);
    expect(formatAccountBalance(-431700000, 'IDR', true)).toBe(`${MINUS_SIGN}Rp431.700.000`);
    expect(formatAccountBalance(0, 'IDR', true)).toBe('Rp0');
  });
});

describe('formatUpdatedDate', () => {
  it('puts the day first and adds the year only outside this year', () => {
    expect(formatUpdatedDate(new Date(2026, 11, 10), '2026-12-11')).toBe('10 Dec');
    expect(formatUpdatedDate(new Date(2025, 10, 28), '2026-12-11')).toBe('28 Nov 2025');
  });
});

describe('buildAccountRow', () => {
  it('builds the phone line two and the accessible name', () => {
    const row = buildAccountRow(account, 'Dad', '2026-12-11');
    expect(row.meta).toBe('Bank Account · Dad · 10 Dec');
    expect(row.ownerInitial).toBe('D');
    expect(row.ariaLabel).toBe(
      'BCA - 2332, balance Rp18.450.000, Bank Account, owned by Dad, updated 10 Dec'
    );
  });

  it('reads a debt as owed and skips a missing owner', () => {
    const row = buildAccountRow(
      { ...account, type: 'loan', account_class: 'debt', balance: '431700000' },
      undefined,
      '2026-12-11'
    );
    expect(row.isDebt).toBe(true);
    expect(row.balance).toBe(431700000);
    expect(row.meta).toBe('Loan · 10 Dec');
    expect(row.ariaLabel).toContain(`owed ${MINUS_SIGN}Rp431.700.000`);
  });
});

describe('accountSheetData', () => {
  it('carries what the panel shows and what its dialogs read', () => {
    const row = buildAccountRow(account, 'Dad', '2026-12-11');
    const sheet = accountSheetData(
      row,
      { type: 'bank_account', category_id: 'c1', created_by_user_id: 'u1' },
      'Bank',
      true,
      null
    );
    expect(sheet).toMatchObject({
      meta: 'Bank Account · Dad · IDR · updated 10 Dec',
      balanceLabel: 'Rp18.450.000',
      href: '/accounts/acc-1',
      categoryId: 'c1',
      ownerId: 'u1',
      check: null,
    });
  });
});
