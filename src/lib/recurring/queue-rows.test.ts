import { describe, expect, it } from 'bun:test';
import type { OpenPayment } from '@/lib/contracts/schedule';
import type { RecurringOccurrenceOutput } from '@/lib/types/recurring';
import type { UpcomingCardBill } from './card-bills';
import { buildQueueRows, countQueueTimings } from './queue-rows';

const TODAY = '2026-12-19';

const occurrence = (id: string, due_date: string) =>
  ({ id, due_date, status: 'pending', templateType: 'expense' }) as RecurringOccurrenceOutput;

const payment = (
  account_id: string,
  month: string,
  state: OpenPayment['state'],
  estimated_date: string | null
) =>
  ({ account_id, month, state, estimated_date, recordable: state !== 'upcoming' }) as OpenPayment;

const describeRow = (row: ReturnType<typeof buildQueueRows>[number]) =>
  row.kind === 'scheduled'
    ? `${row.payment.account_id}:${row.timing}:${row.timingLabel}`
    : row.kind === 'cardBill'
      ? `${row.bill.accountId}:${row.timing}:${row.timingLabel}`
      : `${row.occurrence.id}:${row.timing}:${row.canAct}`;

describe('buildQueueRows', () => {
  it('sorts scheduled payments among occurrences by date, undated ones last in their month', () => {
    const rows = buildQueueRows(
      [
        occurrence('o1', '2026-12-05'),
        occurrence('o2', '2026-12-19'),
        occurrence('o3', '2026-12-28'),
      ],
      [
        payment('h1', '2026-12', 'due', null),
        payment('h2', '2026-12', 'due', '2026-12-19'),
        payment('h3', '2026-11', 'overdue', '2026-11-10'),
        payment('h4', '2026-12', 'due', '2026-12-10'),
      ],
      TODAY
    );
    expect(rows.map(describeRow)).toEqual([
      'h3:Overdue:Nov not received',
      'o1:Overdue:true',
      'h4:Scheduled:Not in yet',
      'o2:Due today:true',
      'h2:Due today:Due today',
      'o3:Scheduled:false',
      'h1:Scheduled:Expected',
    ]);
    expect(countQueueTimings(rows)).toEqual({ Overdue: 2, 'Due today': 2, Scheduled: 3 });
  });

  it('marks next month as upcoming and counts it as scheduled', () => {
    const rows = buildQueueRows([], [payment('h1', '2027-01', 'upcoming', '2027-01-10')], TODAY);
    expect(rows.map(describeRow)).toEqual(['h1:Scheduled:Upcoming']);
  });

  it('places card bills by due date: overdue, due today and due later', () => {
    const bill = (accountId: string, dueDate: string) =>
      ({ accountId, dueDate, remaining: '10', status: 'unpaid' }) as UpcomingCardBill;
    const rows = buildQueueRows([occurrence('o1', '2026-12-05')], [], TODAY, [
      bill('card-b', '2026-12-30'),
      bill('card-a', '2026-12-02'),
      bill('card-c', TODAY),
    ]);
    expect(rows.map(describeRow)).toEqual([
      'card-a:Overdue:Overdue',
      'o1:Overdue:true',
      'card-c:Due today:Due today',
      'card-b:Scheduled:Due',
    ]);
  });
});
