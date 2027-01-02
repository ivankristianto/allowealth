import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test';
import { resetCacheManager } from '@/lib/cache';
import { createMemoryDb, seedWorkspaceOwner } from '@/db/test-helpers/memory-db';
import type { MemoryDb } from '@/db/test-helpers/memory-db';
import {
  editedPayments,
  editedSchedule,
  paymentOutlook,
  type PaymentSchedule,
} from '@/lib/recurring/next-payment';
import {
  FIXTURE_USER,
  FIXTURE_WORKSPACE,
  seedAccount,
  seedCategory,
} from './test-helpers/money-fixtures';
import { RecurringTemplateService } from './recurring-template.service';

type State = 'pending' | 'confirmed' | 'skipped';
interface Row {
  id: string;
  number: number;
  due: string;
  status: State;
}

let memory: MemoryDb;

beforeEach(() => {
  resetCacheManager();
  memory = createMemoryDb();
  seedWorkspaceOwner(memory.raw, FIXTURE_WORKSPACE, FIXTURE_USER);
  seedAccount(memory.raw, 'acc');
  seedCategory(memory.raw, 'food');
});
afterEach(() => {
  setSystemTime();
});

const service = () => new RecurringTemplateService(memory.db);
const at = (today: string) => setSystemTime(new Date(`${today}T12:00:00Z`));

async function createBill(fields: Partial<PaymentSchedule> = {}): Promise<string> {
  const { end_date, total_occurrences, ...rest } = fields;
  const bill = await service().create({
    workspace_id: FIXTURE_WORKSPACE,
    created_by_user_id: FIXTURE_USER,
    name: 'Sample bill',
    type: 'expense',
    amount: '100',
    currency: 'USD',
    category_id: 'food',
    account_id: 'acc',
    day_of_month: 2,
    start_date: '2030-11-01',
    is_installment: Boolean(total_occurrences),
    ...rest,
    ...(end_date ? { end_date } : {}),
    ...(total_occurrences ? { total_occurrences } : {}),
  });
  return bill.id;
}

const rows = (id: string) =>
  memory.raw
    .query<Row, [string]>(
      `SELECT id, occurrence_number AS number, due_date AS due, status FROM recurring_occurrences
       WHERE template_id = ? ORDER BY occurrence_number`
    )
    .all(id);
const settle = (id: string, before: string, status: State = 'confirmed') =>
  memory.raw.run(
    'UPDATE recurring_occurrences SET status = ? WHERE template_id = ? AND due_date < ?',
    [status, id, before]
  );
const pendingDates = (id: string) =>
  rows(id)
    .filter(({ status }) => status === 'pending')
    .map(({ due }) => due);

async function promiseThenSave(id: string, today: string, change: Partial<PaymentSchedule>) {
  at(today);
  const closedBefore = rows(id).filter(({ status }) => status !== 'pending');
  const before = (await service().findById(id, FIXTURE_WORKSPACE))!;
  const plan = (await service().getPaymentPlans(FIXTURE_WORKSPACE, [before])).get(id)!;
  const edited = editedSchedule(plan, change);
  const ends = Boolean(edited.end_date || edited.total_occurrences);
  const promised = paymentOutlook(editedPayments(plan, change), today, ends);
  await service().update(id, FIXTURE_WORKSPACE, { workspace_id: FIXTURE_WORKSPACE, ...change });
  const saved = (await service().findById(id, FIXTURE_WORKSPACE))!;
  expect(rows(id).filter(({ status }) => status !== 'pending')).toEqual(closedBefore);
  if (saved.status === 'active') {
    const dates = pendingDates(id);
    expect(promised.next).toBe(dates.find((due) => due >= today) ?? promised.next);
    expect(promised.overdue).toBe(dates.filter((due) => due < today).length);
  }
  return promised;
}

describe('changing the day of a monthly bill', () => {
  const DAYS = ['2031-01-01', '2031-01-02', '2031-01-15', '2031-01-28', '2031-01-30'];
  const moves = [
    [2, 28],
    [28, 2],
  ] as const;

  for (const [from, to] of moves) {
    for (const today of DAYS) {
      for (const january of ['pending', 'confirmed', 'skipped'] as const) {
        test(`${from} to ${to} on ${today} with January ${january}`, async () => {
          at(today);
          const id = await createBill({ day_of_month: from });
          if (january !== 'pending') settle(id, '2031-02-01', january);
          settle(id, '2031-01-01');
          const settled = rows(id).filter(({ status }) => status !== 'pending');

          const promised = await promiseThenSave(id, today, { day_of_month: to });

          const after = rows(id);
          const day = String(to).padStart(2, '0');
          expect(after.filter(({ status }) => status !== 'pending')).toEqual(settled);
          expect(after.map(({ due }) => due.slice(0, 7))).toEqual([
            '2030-11',
            '2030-12',
            '2031-01',
            '2031-02',
            '2031-03',
            '2031-04',
            '2031-05',
            '2031-06',
            '2031-07',
          ]);
          expect(pendingDates(id).every((due) => due.endsWith(day))).toBe(true);
          const upcoming = pendingDates(id).filter((due) => due >= today);
          expect(promised.next).toBe(upcoming[0]!);
          expect(promised.overdue).toBe(pendingDates(id).length - upcoming.length);
        });
      }
    }

    test(`${from} to ${to} moves an overdue December inside December`, async () => {
      at('2031-01-15');
      const id = await createBill({ day_of_month: from });
      settle(id, '2030-12-01');

      const promised = await promiseThenSave(id, '2031-01-15', { day_of_month: to });

      const day = String(to).padStart(2, '0');
      expect(pendingDates(id)[0]).toBe(`2030-12-${day}`);
      expect(promised.firstOverdue).toBe(`2030-12-${day}`);
      expect(new Set(rows(id).map(({ due }) => due.slice(0, 7))).size).toBe(rows(id).length);
    });
  }

  test('a paused bill comes back on the new day', async () => {
    at('2031-01-15');
    const id = await createBill();
    settle(id, '2031-02-01');
    await service().pause(id, FIXTURE_WORKSPACE);
    await promiseThenSave(id, '2031-01-15', { day_of_month: 28 });
    await service().resume(id, FIXTURE_WORKSPACE);
    expect(pendingDates(id)[0]).toBe('2031-02-28');
    expect(pendingDates(id).every((due) => due.endsWith('28'))).toBe(true);
  });
});

describe('changing how often a bill repeats', () => {
  test('counts from the next open payment', async () => {
    at('2031-01-05');
    const id = await createBill({ day_of_month: 9, start_date: '2030-01-01' });
    settle(id, '2031-01-01');
    const settled = rows(id).slice(0, 12);

    const promised = await promiseThenSave(id, '2031-01-05', { interval_count: 3 });

    expect(rows(id).slice(0, 12)).toEqual(settled);
    expect(pendingDates(id)).toEqual(['2031-01-09', '2031-04-09', '2031-07-09']);
    expect(promised.next).toBe('2031-01-09');
  });

  test('a bill saved as every 28 months gets its monthly payments back', async () => {
    at('2031-01-05');
    const id = await createBill({
      day_of_month: 28,
      interval_count: 28,
      start_date: '2030-12-01',
    });
    settle(id, '2031-01-01');
    expect(pendingDates(id)).toEqual([]);

    const promised = await promiseThenSave(id, '2031-01-05', { interval_count: 1 });

    expect(promised.next).toBe('2031-01-28');
    expect(pendingDates(id)[0]).toBe('2031-01-28');
  });

  test('keeps an installment at the same number and count left', async () => {
    at('2031-01-05');
    const id = await createBill({
      day_of_month: 9,
      start_date: '2030-12-01',
      total_occurrences: 36,
      starting_occurrence_number: 30,
    });
    settle(id, '2031-01-01');
    const plan = { overdue: 0, next: '2031-01-09', remaining: 6 };
    const unchanged = await promiseThenSave(id, '2031-01-05', {});
    expect(unchanged).toMatchObject({ ...plan, last: '2031-06-09' });

    const promised = await promiseThenSave(id, '2031-01-05', { interval_count: 2 });

    expect(promised).toMatchObject({ ...plan, last: '2031-11-09' });
    expect(rows(id).map(({ number }) => number)).toEqual([30, 31, 32, 33, 34]);
  });

  test('from weekly to monthly never lands before the open payment', async () => {
    at('2031-01-05');
    const id = await createBill({ frequency: 'weekly', start_date: '2031-01-06' });
    const promised = await promiseThenSave(id, '2031-01-05', {
      frequency: 'monthly',
      day_of_month: 2,
    });
    expect(promised.next).toBe('2031-02-02');
    expect(pendingDates(id)[0]).toBe('2031-02-02');
  });
});

describe('the number of the next payment', () => {
  test('moves the open payments and keeps their dates and the done ones', async () => {
    at('2031-01-05');
    const id = await createBill({
      day_of_month: 9,
      total_occurrences: 36,
      starting_occurrence_number: 1,
    });
    settle(id, '2031-01-01');
    const settled = rows(id).slice(0, 2);

    const promised = await promiseThenSave(id, '2031-01-05', { starting_occurrence_number: 29 });

    expect(rows(id).slice(0, 2)).toEqual(settled);
    expect(rows(id)[2]).toMatchObject({ number: 31, due: '2031-01-09' });
    expect(promised).toMatchObject({ next: '2031-01-09', last: '2031-06-09', remaining: 6 });
  });

  test('refuses a number a done payment already has, and leaves the payments alone', async () => {
    at('2031-01-05');
    const id = await createBill({ total_occurrences: 36, starting_occurrence_number: 5 });
    settle(id, '2031-02-01');
    const before = rows(id);
    await expect(
      promiseThenSave(id, '2031-01-05', { starting_occurrence_number: 2 })
    ).rejects.toThrow('Enter 8 or more.');
    expect(rows(id)).toEqual(before);
  });

  test('refuses a change while a later payment is already done', async () => {
    at('2031-01-05');
    const id = await createBill({ total_occurrences: 36 });
    memory.raw.run(
      "UPDATE recurring_occurrences SET status = 'confirmed' WHERE template_id = ? AND occurrence_number = 2",
      [id]
    );
    await expect(
      promiseThenSave(id, '2031-01-05', { starting_occurrence_number: 20 })
    ).rejects.toThrow('Payment 1 is still open');
  });
});

describe('what an edit leaves alone', () => {
  test('a name, amount or note keeps every planned payment', async () => {
    at('2031-01-15');
    const id = await createBill();
    const before = rows(id);
    const saved = (await service().findById(id, FIXTURE_WORKSPACE))!;
    await service().update(id, FIXTURE_WORKSPACE, {
      workspace_id: FIXTURE_WORKSPACE,
      name: 'Renamed bill',
      amount: '120',
      description: 'Note',
      day_of_month: saved.day_of_month,
      interval_count: saved.interval_count,
      end_date: saved.end_date,
    });
    expect(rows(id)).toEqual(before);
  });

  test('a gap in old records stays a gap', async () => {
    at('2031-01-15');
    const id = await createBill({ start_date: '2030-01-01' });
    memory.raw.run(
      "DELETE FROM recurring_occurrences WHERE template_id = ? AND due_date < '2030-11-01'",
      [id]
    );
    settle(id, '2031-02-01');
    await promiseThenSave(id, '2031-01-15', { day_of_month: 28 });
    expect(rows(id)[0]!.due).toBe('2030-11-02');
    expect(pendingDates(id)[0]).toBe('2031-02-28');
  });

  test('a weekly bill can be edited', async () => {
    at('2031-01-05');
    const id = await createBill({ frequency: 'weekly', start_date: '2031-01-06' });
    const promised = await promiseThenSave(id, '2031-01-05', { interval_count: 2 });
    expect(promised.next).toBe('2031-01-06');
    expect(pendingDates(id).slice(0, 2)).toEqual(['2031-01-06', '2031-01-20']);
  });
});

describe('edits around overdue, far and paused payments', () => {
  const settleNumber = (id: string, number: number) =>
    memory.raw.run(
      "UPDATE recurring_occurrences SET status = 'confirmed' WHERE template_id = ? AND occurrence_number = ?",
      [id, number]
    );

  test('a renumbered yearly bill continues from its new number without past payments', async () => {
    at('2031-01-05');
    const id = await createBill({
      day_of_month: 1,
      interval_count: 12,
      start_date: '2031-01-01',
      total_occurrences: 10,
    });
    settleNumber(id, 1);
    const promised = await promiseThenSave(id, '2031-01-05', { starting_occurrence_number: 4 });
    expect(promised).toMatchObject({ next: '2032-01-01', remaining: 6 });
    at('2032-02-05');
    await service().generateOccurrences(FIXTURE_WORKSPACE);
    expect(rows(id).map(({ number, due }) => [number, due])).toEqual([
      [1, '2031-01-01'],
      [5, '2032-01-01'],
    ]);
  });

  test('a quicker rhythm keeps the overdue payment and adds none', async () => {
    at('2031-01-05');
    const id = await createBill({ day_of_month: 9, interval_count: 3, start_date: '2030-10-01' });
    const promised = await promiseThenSave(id, '2031-01-05', { interval_count: 1 });
    expect(promised).toMatchObject({ overdue: 1, firstOverdue: '2030-10-09' });
    expect(pendingDates(id).slice(0, 3)).toEqual(['2030-10-09', '2031-01-09', '2031-02-09']);
    await promiseThenSave(id, '2031-01-05', { day_of_month: 20 });
    expect(pendingDates(id).slice(0, 2)).toEqual(['2030-10-20', '2031-01-20']);
  });

  test('a mistaken 28 months can be taken back', async () => {
    at('2031-01-05');
    const id = await createBill({ day_of_month: 28, start_date: '2030-12-01' });
    settle(id, '2031-02-01');
    const mistaken = await promiseThenSave(id, '2031-01-05', { interval_count: 28 });
    expect(pendingDates(id)).toEqual(['2031-02-28']);
    expect(mistaken.next).toBe('2031-02-28');
    settle(id, '2031-03-01');
    await promiseThenSave(id, '2031-01-05', { day_of_month: 27 });
    expect(pendingDates(id)).toEqual(['2033-06-27']);
    const back = await promiseThenSave(id, '2031-01-05', { interval_count: 1 });
    expect(back.next).toBe('2031-03-27');
  });

  test('a payment done early leaves no hole in the new rhythm', async () => {
    at('2031-01-05');
    const id = await createBill({ day_of_month: 9, start_date: '2031-01-01' });
    settleNumber(id, 2);
    await promiseThenSave(id, '2031-01-05', { interval_count: 3 });
    expect(pendingDates(id)).toEqual(['2031-01-09', '2031-03-09', '2031-06-09']);
  });

  test('a paused installment keeps every payment it still has', async () => {
    at('2031-01-05');
    const id = await createBill({ day_of_month: 9, total_occurrences: 12 });
    settle(id, '2031-02-01');
    await service().pause(id, FIXTURE_WORKSPACE);
    at('2031-10-20');
    await promiseThenSave(id, '2031-10-20', { day_of_month: 20 });
    await service().resume(id, FIXTURE_WORKSPACE);
    at('2032-08-01');
    await service().generateOccurrences(FIXTURE_WORKSPACE);
    expect(rows(id).map(({ number }) => number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(pendingDates(id)[0]).toBe('2031-11-20');
    expect(pendingDates(id).at(-1)).toBe('2032-07-20');
  });
});

test('the sentence matches the saved payments for many mixed edits', async () => {
  const today = '2031-01-15';
  const steps: Array<Partial<PaymentSchedule>> = [
    { day_of_month: 28 },
    { interval_count: 3 },
    { frequency: 'weekly', interval_count: 2 },
    { frequency: 'monthly', day_of_month: 5, interval_count: 1 },
    { total_occurrences: 30 },
    { interval_count: 28 },
    { interval_count: 1 },
    { day_of_month: 2 },
    { total_occurrences: null, end_date: '2032-06-30' },
  ];
  for (const settledBefore of ['2030-12-20', '2031-05-01']) {
    for (let first = 0; first < steps.length; first += 1) {
      for (let second = 0; second < steps.length; second += 1) {
        at('2030-10-05');
        const id = await createBill({ day_of_month: 9, start_date: '2030-09-01' });
        at(today);
        await service().generateOccurrences(FIXTURE_WORKSPACE);
        settle(id, settledBefore);
        const overdue = pendingDates(id).filter((due) => due < today).length;
        await promiseThenSave(id, today, steps[first]!);
        const promised = await promiseThenSave(id, today, steps[second]!);
        const movesDayBack = [first, second].some((step) => steps[step]!.day_of_month! < 15);
        if (!movesDayBack) expect(promised.overdue).toBeLessThanOrEqual(overdue);
        const planned = rows(id).length;
        await service().generateOccurrences(FIXTURE_WORKSPACE);
        expect(pendingDates(id).filter((due) => due < today)).toHaveLength(promised.overdue);
        expect(rows(id).length).toBe(planned);
      }
    }
  }
});

describe('two edits in a row and late changes', () => {
  test('overdue weeks stay on their own dates after a change to monthly and a new day', async () => {
    at('2031-01-05');
    const id = await createBill({ frequency: 'weekly', start_date: '2030-12-21' });
    await promiseThenSave(id, '2031-01-05', { frequency: 'monthly', day_of_month: 15 });
    await promiseThenSave(id, '2031-01-05', { day_of_month: 20 });
    expect(pendingDates(id).slice(0, 4)).toEqual([
      '2030-12-21',
      '2030-12-28',
      '2031-01-04',
      '2031-01-20',
    ]);
  });

  test('a total raised late plans the added payments from today', async () => {
    at('2030-08-20');
    const id = await createBill({
      frequency: 'weekly',
      start_date: '2030-08-01',
      total_occurrences: 6,
    });
    settle(id, '2030-08-10');
    const promised = await promiseThenSave(id, '2031-01-15', { total_occurrences: 24 });
    expect(promised).toMatchObject({ overdue: 4, next: '2031-01-16', remaining: 22 });
  });

  test('a far date chosen on purpose survives a new rhythm', async () => {
    at('2031-01-05');
    const id = await createBill({ day_of_month: 9, start_date: '2030-12-01' });
    settle(id, '2031-01-01');
    await promiseThenSave(id, '2031-01-05', { start_date: '2032-05-01' });
    const promised = await promiseThenSave(id, '2031-01-05', { interval_count: 3 });
    expect(promised.next).toBe('2032-06-09');
  });

  test('a paused installment with nothing open still gets its last payments', async () => {
    at('2031-01-05');
    const id = await createBill({ day_of_month: 9, total_occurrences: 12 });
    settle(id, '2032-01-01');
    await service().pause(id, FIXTURE_WORKSPACE);
    at('2031-10-20');
    await promiseThenSave(id, '2031-10-20', { day_of_month: 20 });
    await service().resume(id, FIXTURE_WORKSPACE);
    expect(rows(id).map(({ number }) => number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });
});

test('an end date in the past ends the bill, and the calculation says so first', async () => {
  at('2031-01-15');
  const id = await createBill();
  settle(id, '2031-02-01');
  const promised = await promiseThenSave(id, '2031-01-15', { end_date: '2031-01-10' });
  expect(promised).toMatchObject({ next: null, overdue: 0 });
  expect((await service().findById(id, FIXTURE_WORKSPACE))!.status).toBe('completed');
});
