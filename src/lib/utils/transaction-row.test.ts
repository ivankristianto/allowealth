import { describe, expect, it } from 'bun:test';
import { withHiddenDecimals } from '@/lib/formatting/hidden-decimals-context';
import type { TransactionOutput } from '@/lib/types/transaction';
import {
  buildTransactionRow,
  formatNetAmount,
  formatRowAmount,
  longestRowAmountChars,
  MINUS_SIGN,
  rowButtonContext,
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

  it('adds currency and author context to what the row already displays', () => {
    const row = buildTransactionRow(transaction({ is_recurring: true }), '2026-12-06');
    expect(rowButtonContext(row)).toBe('expense, IDR, added by Dana');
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

describe('formatNetAmount', () => {
  it('signs a net by its own sign and leaves zero bare', () => {
    expect(formatNetAmount(986917, 'IDR')).toBe('+986.917');
    expect(formatNetAmount(-1514922, 'IDR')).toBe(`${MINUS_SIGN}1.514.922`);
    expect(formatNetAmount(0, 'IDR')).toBe('0');
  });
});

describe('buildTransactionRow in a ledger', () => {
  const bca = { id: 'acc-1', name: 'BCA - 2332', type: 'bank_account' };
  const loan = { id: 'acc-2', name: 'Car loan', type: 'loan' };
  const transfer = (overrides: Partial<TransactionOutput>) =>
    transaction({ type: 'transfer', category: null, description: null, ...overrides });

  it('reads a transfer out as money out, named after where it went', () => {
    const row = buildTransactionRow(transfer({ account: bca, toAccount: loan }), '2026-12-06', {
      ledgerAccountId: 'acc-1',
    });
    expect(row.isInflow).toBe(false);
    expect(row.signedAmount).toBe(`${MINUS_SIGN}185.268`);
    expect(row.title).toBe('To Car loan');
    expect(row.meta).toBe('To Car loan');
    expect(row.ariaLabel).toBe('Transfer out: To Car loan, Rp185.268,00');
  });

  it('reads a transfer in as money in, green like income in the sheet', () => {
    const row = buildTransactionRow(
      transfer({ account: loan, toAccount: bca, description: 'Refund' }),
      '2026-12-06',
      { ledgerAccountId: 'acc-1' }
    );
    expect(row.isInflow).toBe(true);
    expect(row.isIncome).toBe(false);
    expect(rowSheetData(row, false).isIncome).toBe(true);
    expect(row.signedAmount).toBe('+185.268');
    expect(row.title).toBe('Refund');
    expect(row.categoryLabel).toBe('From Car loan');
    expect(rowButtonContext(row)).toBe('transfer in, IDR, added by Dana');
  });

  it('drops the account from line two and keeps income and expense signs', () => {
    const expense = buildTransactionRow(transaction(), '2026-12-06', { ledgerAccountId: 'acc-1' });
    expect(expense.meta).toBe('Entertainment');
    expect(expense.signedAmount).toBe(`${MINUS_SIGN}185.268`);
    const income = buildTransactionRow(transaction({ type: 'income' }), '2026-12-06', {
      ledgerAccountId: 'acc-1',
    });
    expect(income.signedAmount).toBe('+185.268');
  });

  describe('an exchange between currencies', () => {
    const dollars = { id: 'acc-usd', name: 'Dollar savings', type: 'bank_account' };
    const exchange = transfer({
      account: dollars,
      toAccount: bca,
      amount: '1000',
      currency: 'USD',
      to_amount: '16300000',
      to_currency: 'IDR',
    });

    it('shows the amount sent on the source and both amounts in the title', () => {
      const row = buildTransactionRow(exchange, '2026-12-06', { ledgerAccountId: 'acc-usd' });
      expect(row.signedAmount).toBe(`${MINUS_SIGN}1,000`);
      expect(row.currency).toBe('USD');
      expect(row.title).toBe('USD 1,000 → Rp16.300.000');
      expect(row.categoryLabel).toBe('To BCA - 2332');
      expect(row.kindLabel).toBe('exchange out');
    });

    it('shows the amount received on the destination', () => {
      const row = buildTransactionRow(exchange, '2026-12-06', { ledgerAccountId: 'acc-1' });
      expect(row.signedAmount).toBe('+16.300.000');
      expect(row.currency).toBe('IDR');
      expect(row.isInflow).toBe(true);
      expect(row.kindLabel).toBe('exchange in');
    });

    it('can be edited and deleted as one exchange, with the rate both ways', () => {
      const sheet = rowSheetData(buildTransactionRow(exchange, '2026-12-06'), true);
      expect(sheet.canChange).toBe(true);
      expect(sheet.editPayload).toMatchObject({
        type: 'transfer',
        amount: '1000',
        to_amount: '16300000',
        account_id: 'acc-usd',
        to_account_id: 'acc-1',
      });
      expect(sheet).toMatchObject({
        transferFrom: 'Dollar savings',
        transferTo: 'BCA - 2332',
        amountSent: 'USD 1,000',
        amountReceived: 'Rp16.300.000',
        exchangeRate: '1 USD = 16.300 IDR\n1 IDR = 0.0000613 USD',
      });
    });

    it('rounds both sides with IDR decimals hidden, keeping the rate and edit amounts exact', () => {
      const withCents = { ...exchange, amount: '1000.25', to_amount: '16300000.50' };
      withHiddenDecimals(['IDR'], () => {
        const destination = buildTransactionRow(withCents, '2026-12-06', {
          ledgerAccountId: 'acc-1',
        });
        expect(destination.title).toBe('USD 1,000.25 → Rp16.300.001');
        expect(destination.signedAmount).toBe('+16.300.001');
        expect(destination.fullAmount).toBe('Rp16.300.001');
        expect(destination.ariaLabel).toContain(', Rp16.300.001');
        expect(destination.exchangeRate).toBe('1 USD = 16.295,93 IDR\n1 IDR = 0.0000614 USD');
        expect(destination.editPayload).toMatchObject({
          amount: '1000.25',
          to_amount: '16300000.50',
        });
      });
    });

    it('offers changes on a same-currency transfer, naming both accounts to delete', () => {
      const sheet = rowSheetData(
        buildTransactionRow(transfer({ account: bca, toAccount: loan }), '2026-12-06'),
        true
      );
      expect(sheet).toMatchObject({
        canChange: true,
        editPayload: {
          type: 'transfer',
          account_id: 'acc-1',
          to_account_id: 'acc-2',
          transaction_date: '2026-12-04',
        },
        deleteDetails: {
          transfer: { from: 'BCA - 2332', to: 'Car loan', amount: 'Rp185.268,00' },
        },
        transferFrom: 'BCA - 2332',
        transferTo: 'Car loan',
        account: '',
        category: '',
        amountSent: '',
        amountReceived: '',
        exchangeRate: '',
      });
    });
  });

  it('names a transfer as one outside a ledger', () => {
    const row = buildTransactionRow(transfer({ account: bca, toAccount: loan }), '2026-12-06');
    expect(row.title).toBe('Transfer');
    expect(row.meta).toBe('Transfer · BCA - 2332');
    expect(row.ariaLabel).toBe('Transfer: Transfer, Rp185.268,00');
  });
});
