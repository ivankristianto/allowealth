import { describe, expect, test } from 'bun:test';
import type { UpcomingCardBill } from '@/lib/recurring/card-bills';
import { accountRowActions, billToPayByCard, primaryAccountAction } from './row-actions';

function bill(accountId: string, dueDate: string): UpcomingCardBill {
  return {
    accountId,
    accountName: `Card ${accountId}`,
    currency: 'IDR',
    statementDate: dueDate,
    dueDate,
    total: '100.00',
    paid: '0.00',
    remaining: '100.00',
    status: 'unpaid',
    balanceRecordedOn: null,
  };
}

describe('primaryAccountAction', () => {
  test('a credit card leads with Pay', () => {
    expect(primaryAccountAction('credit_card')).toBe('pay');
  });

  test('every other account leads with Update', () => {
    for (const type of ['bank_account', 'cash', 'e_wallet', 'loan', 'stock', 'gold']) {
      expect(primaryAccountAction(type)).toBe('update');
    }
  });
});

describe('billToPayByCard', () => {
  test('keeps the earliest unpaid bill of each card', () => {
    const byCard = billToPayByCard([
      bill('a', '2030-03-05'),
      bill('b', '2030-02-20'),
      bill('a', '2030-02-05'),
    ]);
    expect(byCard.a.dueDate).toBe('2030-02-05');
    expect(byCard.b.dueDate).toBe('2030-02-20');
  });
});

describe('accountRowActions', () => {
  test('a card carries its bill and its billing days as text', () => {
    const due = bill('a', '2030-02-05');
    expect(accountRowActions('credit_card', due, { statementDay: 20, dueDay: 5 })).toEqual({
      primary: 'pay',
      payBill: due,
      statementDay: '20',
      dueDay: '5',
    });
  });

  test('a card without an unpaid bill still leads with Pay', () => {
    expect(accountRowActions('credit_card', null, {}).primary).toBe('pay');
  });

  test('an account that is not a card never carries a bill', () => {
    const result = accountRowActions('bank_account', bill('a', '2030-02-05'), {
      statementDay: null,
    });
    expect(result).toEqual({ primary: 'update', payBill: null, statementDay: '', dueDay: '' });
  });
});
