import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test';
import { resetCacheManager } from '@/lib/cache';
import { createMemoryDb, seedWorkspaceOwner } from '@/db/test-helpers/memory-db';
import type { MemoryDb } from '@/db/test-helpers/memory-db';
import type { CreateRecurringTemplateInput } from '@/lib/validation/recurring';
import {
  FIXTURE_USER,
  FIXTURE_WORKSPACE,
  seedAccount,
  seedCategory,
} from './test-helpers/money-fixtures';
import { RecurringForecastService } from './recurring-forecast.service';
import { RecurringTemplateService } from './recurring-template.service';

interface Row {
  id: string;
  number: number;
  due: string;
  status: 'pending' | 'confirmed' | 'skipped';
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
const at = (today: string) => setSystemTime(new Date(`${today}T05:00:00Z`));

async function createBill(fields: Partial<CreateRecurringTemplateInput> = {}): Promise<string> {
  const bill = await service().create({
    workspace_id: FIXTURE_WORKSPACE,
    created_by_user_id: FIXTURE_USER,
    name: 'Sample bill',
    type: 'expense',
    amount: '100',
    currency: 'USD',
    category_id: 'food',
    account_id: 'acc',
    day_of_month: 9,
    start_date: '2031-01-01',
    ...fields,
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
const pending = (id: string) => rows(id).filter(({ status }) => status === 'pending');
const dates = (id: string) => pending(id).map(({ due }) => due);
const payThrough = (id: string, last: string) =>
  memory.raw.run(
    "UPDATE recurring_occurrences SET status = 'confirmed' WHERE template_id = ? AND due_date <= ?",
    [id, last]
  );
const payNumber = (id: string, number: number) =>
  memory.raw.run(
    "UPDATE recurring_occurrences SET status = 'confirmed' WHERE template_id = ? AND occurrence_number = ?",
    [id, number]
  );
const saved = async (id: string) => (await service().findById(id, FIXTURE_WORKSPACE))!;
const edit = (id: string, change: Record<string, unknown>) =>
  service().update(id, FIXTURE_WORKSPACE, { workspace_id: FIXTURE_WORKSPACE, ...change });

async function pauseOn(id: string, day: string) {
  at(day);
  await service().pause(id, FIXTURE_WORKSPACE);
}
async function resumeOn(id: string, day: string) {
  at(day);
  return service().resume(id, FIXTURE_WORKSPACE);
}
async function openOn(id: string, day: string) {
  at(day);
  await service().generateOccurrences(FIXTURE_WORKSPACE);
  return dates(id);
}

describe('a bill that keeps going', () => {
  test('continues from the next date and leaves out what fell due during the pause', async () => {
    at('2031-01-05');
    const id = await createBill();
    payThrough(id, '2031-01-09');
    await pauseOn(id, '2031-01-15');
    const resumed = await resumeOn(id, '2031-04-20');
    expect(resumed).toMatchObject({
      status: 'active',
      nextDueDate: '2031-05-09',
      nextPaymentDate: '2031-05-09',
      missedWhilePaused: 3,
    });
    expect(dates(id).slice(0, 2)).toEqual(['2031-05-09', '2031-06-09']);
    expect(await openOn(id, '2031-04-21')).toEqual(dates(id));
  });

  test('keeps a payment that was overdue before the pause exactly as it was', async () => {
    at('2031-01-05');
    const id = await createBill();
    const overdue = rows(id)[0]!;
    await pauseOn(id, '2031-01-15');
    const resumed = await resumeOn(id, '2031-04-20');
    expect(rows(id)[0]).toEqual(overdue);
    expect(dates(id).slice(0, 2)).toEqual(['2031-01-09', '2031-05-09']);
    expect(resumed).toMatchObject({ nextDueDate: '2031-01-09', nextPaymentDate: '2031-05-09' });
  });

  test('a payment due on the day of resuming is the next one', async () => {
    at('2031-01-05');
    const id = await createBill();
    payThrough(id, '2031-01-09');
    await pauseOn(id, '2031-01-15');
    const resumed = await resumeOn(id, '2031-03-09');
    expect(resumed).toMatchObject({ nextPaymentDate: '2031-03-09', missedWhilePaused: 1 });
    expect(dates(id)[0]).toBe('2031-03-09');
  });

  test('a payment due on the day of pausing falls in the pause', async () => {
    at('2031-01-05');
    const id = await createBill();
    await pauseOn(id, '2031-01-09');
    await resumeOn(id, '2031-01-10');
    expect(dates(id)[0]).toBe('2031-02-09');
  });

  test('pausing and resuming on the same day changes no payment', async () => {
    for (const fields of [{}, { total_occurrences: 12, is_installment: true }]) {
      at('2031-01-05');
      const id = await createBill(fields);
      const before = rows(id);
      const { start_date } = await saved(id);
      for (const day of ['2031-01-09', '2031-01-09']) {
        await pauseOn(id, day);
        const resumed = await resumeOn(id, day);
        expect(resumed).toMatchObject({ nextPaymentDate: '2031-01-09', missedWhilePaused: 0 });
      }
      expect(rows(id)).toEqual(before);
      expect((await saved(id)).start_date).toBe(start_date);
    }
  });

  test('the last day of the month stays the last day', async () => {
    at('2031-01-05');
    const id = await createBill({ day_of_month: 31 });
    payThrough(id, '2031-01-31');
    await pauseOn(id, '2031-02-01');
    await resumeOn(id, '2031-04-10');
    expect(dates(id).slice(0, 3)).toEqual(['2031-04-30', '2031-05-31', '2031-06-30']);
  });

  test('a bill every two weeks keeps its weekday and its weeks', async () => {
    at('2031-01-03');
    const id = await createBill({
      frequency: 'weekly',
      interval_count: 2,
      day_of_month: undefined,
      start_date: '2031-01-03',
    });
    payThrough(id, '2031-01-03');
    await pauseOn(id, '2031-01-04');
    await resumeOn(id, '2031-02-20');
    expect(dates(id).slice(0, 3)).toEqual(['2031-02-28', '2031-03-14', '2031-03-28']);
  });

  test('a yearly bill with an overdue payment never brings the missed one back', async () => {
    at('2031-01-05');
    const id = await createBill({ interval_count: 12 });
    await pauseOn(id, '2031-02-01');
    const resumed = await resumeOn(id, '2032-02-01');
    expect(resumed.nextPaymentDate).toBe('2033-01-09');
    expect(dates(id)).toEqual(['2031-01-09']);
    expect(await openOn(id, '2032-12-01')).toEqual(['2031-01-09', '2033-01-09']);
  });

  test('two pauses in a row both leave their missed payments out', async () => {
    at('2031-01-05');
    const id = await createBill();
    payThrough(id, '2031-01-09');
    await pauseOn(id, '2031-01-15');
    await resumeOn(id, '2031-04-20');
    await pauseOn(id, '2031-04-21');
    const resumed = await resumeOn(id, '2032-04-20');
    expect(resumed).toMatchObject({ nextPaymentDate: '2032-05-09', missedWhilePaused: 12 });
    expect(dates(id)[0]).toBe('2032-05-09');
  });

  test('income follows the same rule', async () => {
    at('2031-01-05');
    const id = await createBill({ type: 'income', day_of_month: 25 });
    payThrough(id, '2031-01-25');
    await pauseOn(id, '2031-02-01');
    await resumeOn(id, '2031-05-26');
    expect(dates(id)[0]).toBe('2031-06-25');
  });
});

describe('a bill that ends after some payments', () => {
  const installment = { total_occurrences: 12, is_installment: true };

  test('still has every remaining payment, so it ends later', async () => {
    at('2031-01-05');
    const id = await createBill({ ...installment, starting_occurrence_number: 5 });
    payThrough(id, '2031-02-09');
    await pauseOn(id, '2031-02-15');
    await resumeOn(id, '2031-05-20');
    await openOn(id, '2031-12-01');
    expect(pending(id).map(({ number, due }) => [number, due])).toEqual([
      [7, '2031-06-09'],
      [8, '2031-07-09'],
      [9, '2031-08-09'],
      [10, '2031-09-09'],
      [11, '2031-10-09'],
      [12, '2031-11-09'],
    ]);
  });

  test('keeps the overdue number and moves only the missed ones', async () => {
    at('2031-01-05');
    const id = await createBill({ ...installment, total_occurrences: 4 });
    await pauseOn(id, '2031-01-20');
    await resumeOn(id, '2032-03-01');
    expect(pending(id).map(({ number, due }) => [number, due])).toEqual([
      [1, '2031-01-09'],
      [2, '2032-03-09'],
      [3, '2032-04-09'],
      [4, '2032-05-09'],
    ]);
  });

  test('a payment made early keeps its month, and no month is paid twice', async () => {
    at('2031-01-05');
    const id = await createBill({ ...installment, total_occurrences: 5 });
    payNumber(id, 1);
    payNumber(id, 4);
    await pauseOn(id, '2031-01-20');
    await resumeOn(id, '2031-02-20');
    expect(rows(id).map(({ number, due }) => [number, due])).toEqual([
      [1, '2031-01-09'],
      [2, '2031-03-09'],
      [3, '2031-05-09'],
      [4, '2031-04-09'],
      [5, '2031-06-09'],
    ]);
  });

  test('a weekly one keeps its weekday', async () => {
    at('2031-01-03');
    const id = await createBill({
      frequency: 'weekly',
      day_of_month: undefined,
      start_date: '2031-01-03',
      total_occurrences: 5,
    });
    payThrough(id, '2031-01-03');
    await pauseOn(id, '2031-01-04');
    await resumeOn(id, '2031-03-01');
    expect(dates(id)).toEqual(['2031-03-07', '2031-03-14', '2031-03-21', '2031-03-28']);
  });

  test('with an end date too, whichever comes first ends it', async () => {
    at('2031-01-05');
    const id = await createBill({ total_occurrences: 12, end_date: '2031-06-30' });
    payThrough(id, '2031-01-09');
    await pauseOn(id, '2031-01-15');
    await resumeOn(id, '2031-04-20');
    expect(dates(id)).toEqual(['2031-05-09', '2031-06-09']);
  });
});

describe('a bill with an end date', () => {
  test('keeps the end date and has fewer payments', async () => {
    at('2031-01-05');
    const id = await createBill({ end_date: '2031-06-30' });
    payThrough(id, '2031-01-09');
    await pauseOn(id, '2031-01-15');
    await resumeOn(id, '2031-04-20');
    expect(dates(id)).toEqual(['2031-05-09', '2031-06-09']);
    expect((await saved(id)).end_date).toBe('2031-06-30');
  });

  test('is completed when the end date passed during the pause', async () => {
    at('2031-01-05');
    const id = await createBill({ end_date: '2031-03-31' });
    payThrough(id, '2031-01-09');
    await pauseOn(id, '2031-01-15');
    const resumed = await resumeOn(id, '2031-04-20');
    expect(resumed).toMatchObject({ status: 'completed', nextPaymentDate: null });
    expect(pending(id)).toEqual([]);
  });

  test('with an overdue payment it stays open for that one only, then completes', async () => {
    at('2031-01-05');
    const id = await createBill({ end_date: '2031-03-31' });
    await pauseOn(id, '2031-01-15');
    const resumed = await resumeOn(id, '2031-04-20');
    expect(resumed).toMatchObject({ status: 'active', nextPaymentDate: null });
    expect(await openOn(id, '2031-04-21')).toEqual(['2031-01-09']);
    payThrough(id, '2031-01-09');
    expect(await openOn(id, '2031-04-22')).toEqual([]);
    expect((await saved(id)).status).toBe('completed');
  });
});

test('payments left out by one resume stay out after a second pause past the end', async () => {
  at('2031-01-05');
  const id = await createBill({ end_date: '2031-07-31' });
  await pauseOn(id, '2031-01-15');
  await resumeOn(id, '2031-04-20');
  await pauseOn(id, '2031-04-25');
  await resumeOn(id, '2031-08-10');
  expect(await openOn(id, '2031-08-11')).toEqual(['2031-01-09']);
  expect((await saved(id)).end_date).toBe('2031-07-31');
});

test('an earlier end date after resuming brings no missed payment back', async () => {
  at('2031-01-05');
  const id = await createBill();
  await pauseOn(id, '2031-01-15');
  await resumeOn(id, '2031-04-20');
  await edit(id, { end_date: '2031-04-30' });
  expect(await openOn(id, '2031-04-21')).toEqual(['2031-01-09']);
});

test('a template read back from a JSON cache gives the same plan', async () => {
  at('2031-01-05');
  const id = await createBill();
  await pauseOn(id, '2031-01-15');
  at('2031-04-20');
  const template = await saved(id);
  const planOf = async (input: typeof template) =>
    (await service().getPaymentPlans(FIXTURE_WORKSPACE, [input])).get(id)!;
  const fromCache = await planOf(JSON.parse(JSON.stringify(template)));
  const direct = await planOf(template);
  expect(fromCache.history).toEqual(direct.history);
  expect(fromCache.missedWhilePaused).toBe(3);
});

describe('a bill edited while it is paused', () => {
  test('a new name after the end date passed brings nothing back', async () => {
    at('2031-01-05');
    const id = await createBill({ end_date: '2031-03-31' });
    await pauseOn(id, '2031-01-05');
    at('2031-04-20');
    await edit(id, { name: 'Renamed bill' });
    await edit(id, { name: 'Renamed again' });
    const resumed = await resumeOn(id, '2031-04-21');
    expect(resumed).toMatchObject({ status: 'completed', nextPaymentDate: null });
    expect(pending(id)).toEqual([]);
  });

  test('a new name keeps the missed payments out and the overdue one in', async () => {
    at('2031-01-05');
    const id = await createBill();
    await pauseOn(id, '2031-01-15');
    at('2031-03-20');
    await edit(id, { name: 'Renamed bill' });
    const resumed = await resumeOn(id, '2031-05-20');
    expect(resumed.status).toBe('active');
    expect(dates(id).slice(0, 2)).toEqual(['2031-01-09', '2031-06-09']);
  });

  test('a new day and a new rhythm count from the next date', async () => {
    at('2031-01-05');
    const id = await createBill();
    payThrough(id, '2031-01-09');
    await pauseOn(id, '2031-01-15');
    at('2031-03-20');
    await edit(id, { day_of_month: 25 });
    await edit(id, { interval_count: 3 });
    await resumeOn(id, '2031-03-20');
    expect(dates(id)).toEqual(['2031-04-25', '2031-07-25']);
  });

  test('sending the saved start date back does not start the bill again', async () => {
    at('2031-01-05');
    const id = await createBill({ total_occurrences: 12, is_installment: true });
    payThrough(id, '2031-01-09');
    await pauseOn(id, '2031-01-15');
    const { start_date, total_occurrences } = await saved(id);
    at('2031-04-20');
    await edit(id, { start_date, total_occurrences, name: 'Renamed plan' });
    const resumed = await resumeOn(id, '2031-04-20');
    expect(resumed.nextPaymentDate).toBe('2031-05-09');
    expect(pending(id)[0]).toMatchObject({ number: 2, due: '2031-05-09' });
  });

  test('a later end date brings no missed payment back', async () => {
    at('2031-01-05');
    const id = await createBill({ end_date: '2031-03-31' });
    payThrough(id, '2031-01-09');
    await pauseOn(id, '2031-01-15');
    at('2031-04-20');
    await edit(id, { end_date: '2031-07-31' });
    await resumeOn(id, '2031-04-20');
    expect(dates(id)).toEqual(['2031-05-09', '2031-06-09', '2031-07-09']);
  });
});

test('the projection of a paused installment ends where it would after resuming', async () => {
  at('2031-01-05');
  const id = await createBill({ total_occurrences: 4, is_installment: true });
  payThrough(id, '2031-01-09');
  await pauseOn(id, '2031-01-15');
  at('2031-04-20');
  const { rows: projected } = await new RecurringForecastService(memory.db).getForecast(
    FIXTURE_WORKSPACE,
    { status: 'all' }
  );
  const months = Object.entries(projected[0]!.months).filter(([, amount]) => amount !== null);
  expect(months.at(-1)![0]).toBe('2031-07');
});

test('the preview of a paused bill names the payments that resuming then plans', async () => {
  const shapes: Array<Partial<CreateRecurringTemplateInput>> = [
    {},
    { total_occurrences: 12 },
    { end_date: '2031-09-30' },
    { interval_count: 3, day_of_month: 31 },
    { frequency: 'weekly', interval_count: 3, day_of_month: undefined, start_date: '2031-01-03' },
  ];
  for (const shape of shapes) {
    for (const paid of ['2030-12-31', '2031-02-10']) {
      for (const resumeDay of ['2031-02-15', '2031-03-09', '2031-08-01', '2032-02-29']) {
        at('2031-01-02');
        const id = await createBill(shape);
        payThrough(id, paid);
        await pauseOn(id, '2031-02-14');
        at(resumeDay);
        const template = await saved(id);
        const plan = (await service().getPaymentPlans(FIXTURE_WORKSPACE, [template])).get(id)!;
        const resumed = await resumeOn(id, resumeDay);
        const planned = dates(id);
        const overdue = planned.filter((due) => due < resumeDay);
        expect(overdue.every((due) => due < '2031-02-14')).toBe(true);
        expect(resumed.missedWhilePaused).toBe(plan.missedWhilePaused);
        expect(resumed.nextPaymentDate).toBe(planned.find((due) => due >= resumeDay) ?? null);
        expect(await openOn(id, resumeDay)).toEqual(planned);
        expect(new Set(rows(id).map(({ due }) => due)).size).toBe(rows(id).length);
      }
    }
  }
});
