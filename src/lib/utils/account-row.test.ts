import { describe, expect, it } from 'bun:test';
import {
  accountIconColors,
  accountIconType,
  accountSheetData,
  buildAccountRow,
  formatAccountBalance,
  formatUpdatedDate,
} from './account-row';
import { MINUS_SIGN } from './transaction-row';
import { ACCOUNT_TYPE_LABELS, type AccountType } from '@/lib/types/account';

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
    expect(formatUpdatedDate('2026-12-10', '2026-12-11')).toBe('10 Dec');
    expect(formatUpdatedDate('2025-11-28', '2026-12-11')).toBe('28 Nov 2025');
  });
});

const TODAY = { todayIso: '2026-12-11', timeZone: 'UTC' };

describe('buildAccountRow', () => {
  it('dates an update by the day in the workspace time zone', () => {
    const updated = { ...account, last_updated: new Date('2026-12-31T23:59:00Z') };
    const labelIn = (timeZone: string) =>
      buildAccountRow(updated, 'Dad', { todayIso: '2027-01-01', timeZone }).updatedLabel;
    expect(labelIn('Asia/Jakarta')).toBe('1 Jan');
    expect(labelIn('America/New_York')).toBe('31 Dec 2026');
  });

  it('builds the phone line two and owner initial', () => {
    const row = buildAccountRow(account, 'Dad', TODAY);
    expect(row.meta).toBe('Bank Account · Dad · 10 Dec');
    expect(row.ownerInitial).toBe('D');
  });

  it('formats a signed debt and skips a missing owner', () => {
    const row = buildAccountRow(
      { ...account, type: 'loan', account_class: 'debt', balance: '431700000' },
      undefined,
      TODAY
    );
    expect(row.isDebt).toBe(true);
    expect(row.balance).toBe(431700000);
    expect(row.meta).toBe('Loan · 10 Dec');
    expect(row.balanceLabel).toBe(`${MINUS_SIGN}Rp431.700.000`);
    expect(row.spokenDebtLabel).toBe('Owed Rp431.700.000');
  });

  it('shows a card holding a credit without a minus and says so', () => {
    const row = buildAccountRow(
      { ...account, type: 'credit_card', account_class: 'debt', balance: '-100000' },
      undefined,
      TODAY
    );
    expect(row.balanceLabel).toBe('Rp100.000');
    expect(row.spokenDebtLabel).toBe('In credit Rp100.000');
  });
});

describe('accountSheetData', () => {
  it('carries what the panel shows and what its dialogs read', () => {
    const row = buildAccountRow(account, 'Dad', TODAY);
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

describe('accountIconType', () => {
  it('shows gold for an other account filed under the default commodities category', () => {
    expect(accountIconType('other', 'Commodities & Precious Metals')).toBe('gold');
  });

  it('keeps the stored type when it has its own icon or the category is not a default one', () => {
    expect(accountIconType('insurance_cash_value', 'Policies')).toBe('insurance_cash_value');
    expect(accountIconType('gold', null)).toBe('gold');
    expect(accountIconType('other', 'Policies')).toBe('other');
    expect(accountIconType('other', 'Other')).toBe('other');
    expect(accountIconType('bank_account', 'Commodities & Precious Metals')).toBe('bank_account');
  });
});

describe('accountIconColors', () => {
  it('tints the circle with the type colour, as transaction rows do with a category colour', () => {
    expect(accountIconColors('gold')).toEqual({
      iconColor: 'var(--color-series-2)',
      iconFill: 'color-mix(in srgb, var(--color-series-2) 14%, var(--color-surface))',
    });
    expect(accountIconColors('insurance_cash_value').iconColor).toBe('var(--color-accent)');
  });

  it('keeps an other account on the neutral circle', () => {
    expect(accountIconColors('other')).toEqual({
      iconColor: 'var(--color-ink-muted)',
      iconFill: 'var(--color-surface-strong)',
    });
  });

  it('never uses the warning or danger colours', () => {
    for (const type of Object.keys(ACCOUNT_TYPE_LABELS) as AccountType[]) {
      expect(accountIconColors(type).iconColor).not.toMatch(/warning|danger/);
    }
  });
});
