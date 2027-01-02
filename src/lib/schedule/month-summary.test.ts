import { describe, expect, test } from 'bun:test';
import type { ScheduleCell, ScheduleHolding, ScheduleYearResponse } from '@/lib/contracts/schedule';
import { monthSummaries } from './month-summary';

const MONTHS = ['2031-01', '2031-02'];

const cell = (month: string, patch: Partial<ScheduleCell> = {}): ScheduleCell => ({
  month,
  held: true,
  matures: false,
  basis: 'empty',
  amount: null,
  converted: null,
  expected: null,
  computed: null,
  override: null,
  fx_rate: null,
  payment_dates: [],
  estimated_date: null,
  estimated_date_source: null,
  received_date: null,
  unmatched_receipts: 0,
  ...patch,
});

const holding = (
  id: string,
  currency: 'IDR' | 'USD',
  january: Partial<ScheduleCell>
): ScheduleHolding =>
  ({
    account_id: id,
    name: `Holding ${id}`,
    currency,
    cells: [cell('2031-01', january), cell('2031-02')],
  }) as ScheduleHolding;

const year = (holdings: ScheduleHolding[], januaryTotal: string): ScheduleYearResponse =>
  ({
    currency: 'IDR',
    months: MONTHS.map((month) => ({
      month,
      closed: false,
      before_records: false,
      receipts: 'none',
    })),
    holdings,
    totals: { months: [januaryTotal, '0'], total: januaryTotal },
  }) as unknown as ScheduleYearResponse;

describe('monthSummaries', () => {
  test('splits received from pending, ranks the top payments and keeps an empty month', () => {
    const data = year(
      [
        holding('a', 'IDR', { basis: 'received', amount: '100000', converted: '100000' }),
        holding('b', 'IDR', { basis: 'scheduled', amount: '250000', converted: '250000' }),
        holding('c', 'USD', { basis: 'override', amount: '10.50', converted: '160000' }),
        holding('d', 'IDR', { basis: 'scheduled', amount: '5000', converted: '5000' }),
        holding('e', 'IDR', { basis: 'missed', amount: '0', converted: '0', expected: '7000' }),
        holding('f', 'IDR', {}),
      ],
      '515000'
    );

    const [january, february] = monthSummaries(data);

    expect(january).toMatchObject({
      month: '2031-01',
      total: '515000',
      received: '100000',
      pending: '415000',
      payments: 4,
      received_payments: 1,
      missed: 1,
      held_without_payment: 1,
    });
    expect(january!.top.map((payment) => payment.account_id)).toEqual(['b', 'c', 'a']);
    expect(january!.top[1]).toMatchObject({ currency: 'USD', amount: '10.50' });

    expect(february).toMatchObject({
      month: '2031-02',
      total: '0',
      received: '0',
      pending: '0',
      payments: 0,
      missed: 0,
      held_without_payment: 6,
      top: [],
    });
  });

  test('a payment with no exchange rate is listed but left out of the sums', () => {
    const data = year(
      [holding('a', 'USD', { basis: 'scheduled', amount: '20.00', converted: null })],
      '0'
    );
    const [january] = monthSummaries(data);
    expect(january).toMatchObject({ payments: 1, pending: '0', received: '0' });
    expect(january!.top).toHaveLength(1);
  });
});
