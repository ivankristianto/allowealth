import { describe, expect, it } from 'bun:test';
import type { OpenPayment } from '@/lib/contracts/schedule';
import type { RecurringOccurrenceOutput } from '@/lib/types/recurring';
import type { UpcomingCardBill } from './card-bills';
import { upcomingMonths } from './lookahead';
import { groupUpcomingByMonth } from './upcoming';

const occurrence = (
  id: string,
  due_date: string,
  templateType: 'income' | 'expense',
  amount: string
) =>
  ({
    id,
    due_date,
    status: 'pending',
    templateType,
    templateAmount: amount,
    currency: 'USD',
  }) as RecurringOccurrenceOutput;

const payment = (account_id: string, month: string, amount: string) =>
  ({
    account_id,
    month,
    amount,
    currency: 'USD',
    state: 'upcoming',
    estimated_date: `${month}-20`,
  }) as OpenPayment;

describe('groupUpcomingByMonth', () => {
  const months = upcomingMonths('2031-11');

  it('lists the six months after the current one, across the year end', () => {
    expect(months).toEqual(['2031-12', '2032-01', '2032-02', '2032-03', '2032-04', '2032-05']);
  });

  it('groups rows by month with per-month totals and keeps empty months', () => {
    const grouped = groupUpcomingByMonth(
      months,
      [
        occurrence('rent-feb', '2032-02-29', 'expense', '700'),
        occurrence('salary-dec', '2031-12-25', 'income', '1500.50'),
        occurrence('rent-dec', '2031-12-01', 'expense', '700'),
      ],
      [payment('coupon', '2031-12', '25.25')],
      '2031-11-15'
    );

    expect(grouped.map((group) => group.rows.length)).toEqual([3, 0, 1, 0, 0, 0]);
    const december = grouped[0]!;
    expect(
      december.rows.map((row) =>
        row.kind === 'scheduled'
          ? row.payment.account_id
          : row.kind === 'cardBill'
            ? row.bill.accountId
            : row.occurrence.id
      )
    ).toEqual(['rent-dec', 'coupon', 'salary-dec']);
    expect(december.summary.incomeByCurrency).toEqual([{ currency: 'USD', amount: '1525.75' }]);
    expect(december.summary.expenseByCurrency).toEqual([{ currency: 'USD', amount: '700' }]);
    expect(grouped[2]!.summary.expenseByCurrency).toEqual([{ currency: 'USD', amount: '700' }]);
  });

  it('puts a card bill in the month it is due and counts what is left in expenses', () => {
    const bill = {
      accountId: 'card',
      accountName: 'Test Card',
      currency: 'USD',
      statementDate: '2031-12-17',
      dueDate: '2032-01-02',
      total: '300.40',
      paid: '100',
      remaining: '200.40',
      status: 'partial',
    } as UpcomingCardBill;
    const grouped = groupUpcomingByMonth(months, [], [], '2031-11-15', [bill]);

    expect(grouped.map((group) => group.rows.length)).toEqual([0, 1, 0, 0, 0, 0]);
    expect(grouped[1]!.summary.expenseByCurrency).toEqual([{ currency: 'USD', amount: '200.4' }]);
    expect(grouped[1]!.summary.upcomingExpenseCount).toBe(1);
  });
});
