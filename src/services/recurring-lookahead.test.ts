import { afterAll, beforeAll, beforeEach, describe, expect, it, setSystemTime } from 'bun:test';
import { resetCacheManager } from '@/lib/cache';
import { createMemoryDb, seedWorkspaceOwner } from '@/db/test-helpers/memory-db';
import type { MemoryDb } from '@/db/test-helpers/memory-db';
import {
  FIXTURE_USER,
  FIXTURE_WORKSPACE,
  seedAccount,
  seedCategory,
} from './test-helpers/money-fixtures';
import { RecurringTemplateService } from './recurring-template.service';

const TODAY = new Date('2031-01-10T12:00:00Z');

function seedTemplate(
  raw: MemoryDb['raw'],
  id: string,
  fields: { startDate: string; day: number; interval?: number; endDate?: string }
) {
  raw.run(
    `INSERT INTO recurring_templates (id, workspace_id, created_by_user_id, name, type, amount, currency,
       category_id, account_id, day_of_month, frequency, interval_count, start_date, end_date, status)
     VALUES (?, ?, ?, ?, 'expense', '100', 'USD', 'food', 'acc', ?, 'monthly', ?, ?, ?, 'active')`,
    [
      id,
      FIXTURE_WORKSPACE,
      FIXTURE_USER,
      `Template ${id}`,
      fields.day,
      fields.interval ?? 1,
      fields.startDate,
      fields.endDate ?? null,
    ]
  );
}

function dueDates(raw: MemoryDb['raw'], templateId: string): string[] {
  return raw
    .query<{ due_date: string }, [string]>(
      'SELECT due_date FROM recurring_occurrences WHERE template_id = ? ORDER BY occurrence_number'
    )
    .all(templateId)
    .map((row) => row.due_date);
}

function templateStatus(raw: MemoryDb['raw'], templateId: string): string | undefined {
  return raw
    .query<{ status: string }, [string]>('SELECT status FROM recurring_templates WHERE id = ?')
    .get(templateId)?.status;
}

describe('RecurringTemplateService.generateOccurrences() lookahead', () => {
  let memory: MemoryDb;

  beforeAll(() => setSystemTime(TODAY));
  afterAll(() => setSystemTime());

  beforeEach(async () => {
    resetCacheManager();
    memory = createMemoryDb();
    const { raw } = memory;
    seedWorkspaceOwner(raw, FIXTURE_WORKSPACE, FIXTURE_USER);
    seedAccount(raw, 'acc');
    seedCategory(raw, 'food');
    seedTemplate(raw, 'month-end', { startDate: '2030-12-31', day: 31 });
    seedTemplate(raw, 'quarterly', { startDate: '2030-11-15', day: 15, interval: 3 });
    seedTemplate(raw, 'yearly', { startDate: '2030-03-01', day: 1, interval: 12 });
    seedTemplate(raw, 'ending', { startDate: '2030-12-10', day: 10, endDate: '2031-04-20' });
    await new RecurringTemplateService(memory.db).generateOccurrences(FIXTURE_WORKSPACE);
  });

  it('plans monthly occurrences through the sixth month ahead, clamping the 31st', () => {
    expect(dueDates(memory.raw, 'month-end')).toEqual([
      '2030-12-31',
      '2031-01-31',
      '2031-02-28',
      '2031-03-31',
      '2031-04-30',
      '2031-05-31',
      '2031-06-30',
      '2031-07-31',
    ]);
  });

  it('keeps a new installment active while its planned items are pending', async () => {
    const created = await new RecurringTemplateService(memory.db).create({
      workspace_id: FIXTURE_WORKSPACE,
      created_by_user_id: FIXTURE_USER,
      name: 'Sample installment',
      type: 'expense',
      amount: '250',
      currency: 'USD',
      category_id: 'food',
      account_id: 'acc',
      day_of_month: 15,
      start_date: '2031-01-15',
      total_occurrences: 3,
      is_installment: true,
      starting_occurrence_number: 1,
    });

    expect(dueDates(memory.raw, created.id)).toEqual(['2031-01-15', '2031-02-15', '2031-03-15']);
    expect(templateStatus(memory.raw, created.id)).toBe('active');
  });

  it('plans quarterly and yearly schedules inside the same window', () => {
    expect(dueDates(memory.raw, 'quarterly')).toEqual(['2030-11-15', '2031-02-15', '2031-05-15']);
    expect(dueDates(memory.raw, 'yearly')).toEqual(['2030-03-01', '2031-03-01']);
  });

  it('stops at the end date and completes the template only after its items are settled', async () => {
    expect(dueDates(memory.raw, 'ending')).toEqual([
      '2030-12-10',
      '2031-01-10',
      '2031-02-10',
      '2031-03-10',
      '2031-04-10',
    ]);
    expect(templateStatus(memory.raw, 'ending')).toBe('active');

    memory.raw.run(
      "UPDATE recurring_occurrences SET status = 'skipped' WHERE template_id = 'ending'"
    );
    resetCacheManager();
    await new RecurringTemplateService(memory.db).generateOccurrences(FIXTURE_WORKSPACE);
    expect(templateStatus(memory.raw, 'ending')).toBe('completed');
    expect(dueDates(memory.raw, 'ending')).toHaveLength(5);
  });
});

describe('RecurringTemplateService.update() schedule change', () => {
  let memory: MemoryDb;

  beforeAll(() => setSystemTime(TODAY));
  afterAll(() => setSystemTime());

  beforeEach(async () => {
    resetCacheManager();
    memory = createMemoryDb();
    const { raw } = memory;
    seedWorkspaceOwner(raw, FIXTURE_WORKSPACE, FIXTURE_USER);
    seedAccount(raw, 'acc');
    seedCategory(raw, 'food');
    seedTemplate(raw, 'moved', { startDate: '2030-01-01', day: 2 });
    await new RecurringTemplateService(memory.db).generateOccurrences(FIXTURE_WORKSPACE);
    raw.run(
      "UPDATE recurring_occurrences SET status = 'skipped' WHERE template_id = 'moved' AND due_date = '2030-12-02'"
    );
  });

  it('replaces pending items from the old schedule when the start moves forward, a skipped item keeping its position', async () => {
    const updated = await new RecurringTemplateService(memory.db).update(
      'moved',
      FIXTURE_WORKSPACE,
      { workspace_id: FIXTURE_WORKSPACE, start_date: '2031-01-01' }
    );

    const pending = memory.raw
      .query<{ due_date: string }, [string]>(
        "SELECT due_date FROM recurring_occurrences WHERE template_id = ? AND status = 'pending' ORDER BY due_date"
      )
      .all('moved')
      .map((row) => row.due_date);

    expect(updated.nextDueDate).toBe('2031-01-02');
    expect(pending).toEqual([
      '2031-01-02',
      '2031-02-02',
      '2031-03-02',
      '2031-04-02',
      '2031-05-02',
      '2031-06-02',
      '2031-07-02',
      '2031-08-02',
      '2031-09-02',
      '2031-10-02',
      '2031-11-02',
    ]);
    expect(updated.skippedCount).toBe(1);
    expect(pending).not.toContain('2031-12-02');
  });

  it('plans from a lowered starting number in the same edit', async () => {
    memory.raw.run(
      `INSERT INTO recurring_templates (id, workspace_id, created_by_user_id, name, type, amount, currency,
         category_id, account_id, day_of_month, frequency, interval_count, start_date, total_occurrences,
         is_installment, installment_label, starting_occurrence_number, status)
       VALUES ('plan', ?, ?, 'Sample plan', 'expense', '100', 'USD', 'food', 'acc', 1, 'monthly', 1,
         '2031-01-01', 12, 1, 'Plan', 5, 'active')`,
      [FIXTURE_WORKSPACE, FIXTURE_USER]
    );
    const service = new RecurringTemplateService(memory.db);
    await service.generateOccurrences(FIXTURE_WORKSPACE);

    await service.update('plan', FIXTURE_WORKSPACE, {
      workspace_id: FIXTURE_WORKSPACE,
      starting_occurrence_number: 1,
    });

    expect(dueDates(memory.raw, 'plan')).toEqual([
      '2031-01-01',
      '2031-02-01',
      '2031-03-01',
      '2031-04-01',
      '2031-05-01',
      '2031-06-01',
      '2031-07-01',
    ]);
  });
});
