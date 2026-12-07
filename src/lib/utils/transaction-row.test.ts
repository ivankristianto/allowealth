import { describe, expect, it } from 'bun:test';
import type { TransactionOutput } from '@/lib/types/transaction';
import {
  buildTransactionRow,
  formatRowAmount,
  longestRowAmountChars,
  MINUS_SIGN,
  rowButtonLabel,
  rowSheetData,
} from './transaction-row';

function transaction(overrides: Partial<TransactionOutput> = {}): TransactionOutput {
  return {
    id: 'tx-1',
    type: 'expense',
    amount: '185268.00',
    currency: 'IDR',
    description: 'Streaming rental',
    transaction_date: new Date(2026, 11, 4),
    updated_by_user_id: null,
    deleted_by_user_id: null,
    deleted_at: null,
    created_at: new Date(2026, 11, 4),
    updated_at: new Date(2026, 11, 4),
    category: { id: 'cat-1', name: 'Entertainment', type: 'expense', icon: 'tv', color: 'bg-info' },
    account: { id: 'acc-1', name: 'BCA - 2332', type: 'bank_account' },
    created_by_user_name: 'Dana',
    ...overrides,
  } as TransactionOutput;
}

describe('formatRowAmount', () => {
  it('drops the symbol and a zero fraction, signs by type', () => {
    expect(formatRowAmount(185268, 'IDR', false)).toBe(`${MINUS_SIGN}185.268`);
    expect(formatRowAmount(5000000, 'IDR', true)).toBe('+5.000.000');
  });

  it('keeps a non-zero fraction', () => {
    expect(formatRowAmount(12.5, 'USD', false)).toBe(`${MINUS_SIGN}12.50`);
    expect(formatRowAmount(1500.5, 'IDR', true)).toBe('+1.500,50');
  });
});

describe('longestRowAmountChars', () => {
  it('counts the longest formatted amount in the list, sign included', () => {
    const list = [
      transaction({ amount: '185268.00' }),
      transaction({ amount: '123456789000.00' }),
      transaction({ amount: '1234567.89', currency: 'USD', type: 'income' }),
    ];
    // −123.456.789.000: a 12-digit IDR amount is the widest realistic one
    expect(longestRowAmountChars(list)).toBe(16);
    expect(longestRowAmountChars([])).toBe(0);
  });
});

describe('buildTransactionRow', () => {
  it('builds both lines of the phone row', () => {
    const row = buildTransactionRow(transaction(), '2026-12-06');
    expect(row.title).toBe('Streaming rental');
    expect(row.signedAmount).toBe(`${MINUS_SIGN}185.268`);
    expect(row.meta).toBe('Entertainment · BCA - 2332');
    expect(row.createdByInitial).toBe('D');
    expect(row.iconColor).toBe('var(--color-info)');
    expect(row.iconFill).toBe('color-mix(in srgb, var(--color-info) 14%, var(--color-surface))');
    expect(row.fullAmount).toBe('Rp185.268,00');
  });

  it('labels dates relative to the workspace today', () => {
    expect(buildTransactionRow(transaction(), '2026-12-04').shortDate).toBe('Today');
    expect(buildTransactionRow(transaction(), '2026-12-05').shortDate).toBe('Yesterday');
    expect(buildTransactionRow(transaction(), '2026-12-06').shortDate).toBe('Dec 4');
    expect(buildTransactionRow(transaction(), '2027-01-10').shortDate).toBe('Dec 4, 2026');
    expect(buildTransactionRow(transaction(), '2026-12-06').longDate).toBe('Fri, 4 Dec 2026');
  });

  it('falls back to the category name, and to a muted icon without a category', () => {
    const row = buildTransactionRow(
      transaction({ description: '  ', category: null, type: 'transfer' }),
      '2026-12-06'
    );
    expect(row.title).toBe('Transfer');
    expect(row.categoryIcon).toBe('arrow-left-right');
    expect(row.iconColor).toBe('var(--color-ink-muted)');
    expect(row.iconFill).toBe('var(--color-surface-strong)');
    expect(row.editPayload).toBeNull();
    expect(row.convertToRecurringHref).toBe('');
  });

  it('builds the edit payload with an empty title for a description-less row', () => {
    const row = buildTransactionRow(transaction({ description: null }), '2026-12-06');
    expect(row.editPayload).toEqual({
      id: 'tx-1',
      type: 'expense',
      title: '',
      amount: '185268.00',
      currency: 'IDR',
      category_id: 'cat-1',
      account_id: 'acc-1',
      transaction_date: '2026-12-04',
    });
  });

  it('links Convert to recurring with the row’s day and month', () => {
    const href = buildTransactionRow(transaction(), '2026-12-06').convertToRecurringHref;
    const params = new URL(href, 'http://x').searchParams;
    expect(params.get('tx_day')).toBe('4');
    expect(params.get('tx_start_month')).toBe('2026-12');
    expect(params.get('tx_description')).toBe('Streaming rental');
  });

  it('names the row button with everything both lines show', () => {
    const row = buildTransactionRow(transaction({ is_recurring: true }), '2026-12-06');
    expect(rowButtonLabel(row)).toBe(
      'Streaming rental, expense Rp185.268,00, Entertainment, BCA - 2332, added by Dana, recurring'
    );
  });
});

describe('rowSheetData', () => {
  it('offers changes only on a live, editable row in a list that allows them', () => {
    const row = buildTransactionRow(transaction(), '2026-12-06');
    expect(rowSheetData(row, true).canChange).toBe(true);
    expect(rowSheetData(row, false).canChange).toBe(false);
    const deleted = buildTransactionRow(transaction({ deleted_at: new Date() }), '2026-12-06');
    expect(rowSheetData(deleted, true).canChange).toBe(false);
  });
});
