import { beforeEach, describe, expect, test } from 'bun:test';
import { createMemoryDb, seedWorkspaceOwner, type MemoryDb } from '@/db/test-helpers/memory-db';
import {
  FIXTURE_USER,
  FIXTURE_WORKSPACE,
  seedAccount,
  seedCategory,
  seedTransaction,
} from './test-helpers/money-fixtures';
import { ReportService } from './report.service';

const NOW = new Date('2026-12-10T12:00:00Z');
const RISING = [100, 100, 100, 200, 200, 200];

describe('ReportService.getCreepingUp', () => {
  let memory: MemoryDb;
  let service: ReportService;
  let sequence = 0;

  const add = (
    isoDate: string,
    amount: number | string,
    fields: Partial<Parameters<typeof seedTransaction>[2]> = {}
  ) => {
    const id = `t${++sequence}`;
    seedTransaction(memory.raw, id, {
      amount: String(amount),
      accountId: 'acc',
      date: new Date(`${isoDate}T12:00:00Z`),
      categoryId: 'food',
      currency: 'IDR',
      ...fields,
    });
    return id;
  };
  const addMonths = (values: number[], fields: Parameters<typeof add>[2] = {}) =>
    values.forEach((value, index) =>
      add(`2026-${String(index + 6).padStart(2, '0')}-15`, value, fields)
    );
  const find = (now = NOW, timeZone = 'UTC', currency: 'IDR' | 'USD' = 'IDR') =>
    service.getCreepingUp(FIXTURE_WORKSPACE, currency, timeZone, now);
  const valuesOf = async (id = 'food') =>
    (await find()).categories
      .find((category) => category.id === id)
      ?.months.map(({ value }) => Number(value));

  beforeEach(() => {
    sequence = 0;
    memory = createMemoryDb();
    seedWorkspaceOwner(memory.raw, FIXTURE_WORKSPACE, FIXTURE_USER);
    seedAccount(memory.raw, 'acc', { currency: 'IDR' });
    seedAccount(memory.raw, 'savings', { currency: 'IDR' });
    seedCategory(memory.raw, 'food');
    seedCategory(memory.raw, 'refunds', 'income');
    service = new ReportService(memory.db);
    add('2026-05-20', 1);
  });

  test('lists a rising category and ignores the running month', async () => {
    addMonths(RISING);
    add('2026-12-05', 999_999);
    expect(await valuesOf()).toEqual(RISING);
  });

  test('matches the expense report for the same month', async () => {
    addMonths(RISING);
    add('2026-11-01', '0.35');
    add('2026-11-30', '10.10');
    const report = await service.getMonthlyReport(FIXTURE_WORKSPACE, '2026-11', 'IDR');
    expect((await valuesOf())?.at(-1)).toBe(Number(report.expenseByCategory[0].value));
  });

  test('counts expenses only: no transfer, card payment, income refund or deleted entry', async () => {
    addMonths(RISING);
    add('2026-11-10', 5000, { type: 'transfer', categoryId: null, toAccountId: 'savings' });
    addMonths(RISING, { type: 'income', categoryId: 'refunds' });
    add('2026-11-12', 5000, { deleted: true });
    expect(await valuesOf()).toEqual(RISING);
    expect((await find()).categories.map(({ id }) => id)).toEqual(['food']);
  });

  test('takes a negative expense off its category', async () => {
    addMonths(RISING);
    add('2026-11-20', '-40.50');
    expect((await valuesOf())?.at(-1)).toBe(159.5);
  });

  test('keeps currencies apart', async () => {
    addMonths(RISING);
    addMonths([10, 10, 10, 10, 10, 10], { currency: 'USD' });
    add('2026-05-20', 1, { currency: 'USD' });
    expect(await valuesOf()).toEqual(RISING);
    expect((await find(NOW, 'UTC', 'USD')).categories).toEqual([]);
  });

  test("leaves out another workspace's spending", async () => {
    seedWorkspaceOwner(memory.raw, 'ws-other', 'user-other');
    addMonths([100, 100, 100, 100, 100, 100]);
    for (const month of ['09', '10', '11']) {
      const id = add(`2026-${month}-16`, 5000);
      memory.raw.run(`UPDATE transactions SET workspace_id = 'ws-other' WHERE id = ?`, [id]);
    }
    expect((await find()).categories).toEqual([]);
    expect((await service.getCreepingUp('ws-other', 'IDR', 'UTC', NOW)).categories).toEqual([]);
  });

  test('needs six full months of records', async () => {
    memory.raw.run(`DELETE FROM transactions`);
    addMonths(RISING);
    expect((await find()).categories).toEqual([]);

    add('2026-06-01', 1, { type: 'income', categoryId: 'refunds' });
    expect(await valuesOf()).toEqual(RISING);
  });

  test('takes the running month from the workspace time zone', async () => {
    const newYearInJakarta = new Date('2026-12-31T18:00:00Z');
    expect((await find(newYearInJakarta, 'Asia/Jakarta')).recentMonths.at(-1)).toBe('2026-12');
    expect((await find(newYearInJakarta, 'UTC')).recentMonths.at(-1)).toBe('2026-11');
  });
});
