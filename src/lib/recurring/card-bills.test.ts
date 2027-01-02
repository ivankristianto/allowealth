import { describe, expect, it } from 'bun:test';
import type { CardStatementSummary } from '@/services/credit-card-bill.service';
import {
  cardBillsDueIn,
  cardBillsForQueue,
  cardCycleOverview,
  unpaidCardBills,
} from './card-bills';

const card = (
  accountId: string,
  bills: Array<{ statementDate: string; dueDate: string; remaining: string; paid?: string }>
): CardStatementSummary => ({
  accountId,
  accountName: `Card ${accountId}`,
  currency: 'IDR',
  terms: { statementDay: 17, dueDay: 2 },
  balanceRecordedOn: null,
  bills: bills.map((bill) => ({
    ...bill,
    startDate: bill.statementDate,
    total: '100',
    paid: bill.paid ?? '0',
    status: bill.remaining === '0.00' ? 'paid' : bill.paid ? 'partial' : 'unpaid',
  })),
  openCycle: {
    startDate: '2030-03-18',
    statementDate: '2030-04-17',
    dueDate: '2030-05-02',
    total: '42.50',
    paid: '0.00',
  },
});

const cards = [
  card('b', [{ statementDate: '2030-03-17', dueDate: '2030-04-02', remaining: '100' }]),
  card('a', [
    { statementDate: '2030-01-17', dueDate: '2030-02-02', remaining: '0.00', paid: '100' },
    { statementDate: '2030-02-17', dueDate: '2030-03-02', remaining: '60', paid: '40' },
    { statementDate: '2030-03-17', dueDate: '2030-04-02', remaining: '100' },
  ]),
];

describe('card bills on Recurring', () => {
  it('drops paid bills and orders the rest by due date, then card name', () => {
    expect(unpaidCardBills(cards).map((bill) => `${bill.accountId}:${bill.dueDate}`)).toEqual([
      'a:2030-03-02',
      'a:2030-04-02',
      'b:2030-04-02',
    ]);
  });

  it('shows bills due in the month, and in the current month also the overdue ones', () => {
    const bills = unpaidCardBills(cards);
    expect(cardBillsDueIn(bills, '2030-03').map((bill) => bill.accountId)).toEqual(['a']);
    expect(cardBillsForQueue(bills, '2030-04', '2030-04-05')).toHaveLength(3);
    expect(cardBillsForQueue(bills, '2030-05', '2030-04-05')).toEqual([]);
  });

  it('gives each card its spending so far and its unpaid bills', () => {
    const [b, a] = cardCycleOverview(cards);
    expect(b).toMatchObject({ accountId: 'b', spentSoFar: '42.50', openDueDate: '2030-05-02' });
    expect(a?.unpaid.map((bill) => bill.status)).toEqual(['partial', 'unpaid']);
  });
});
