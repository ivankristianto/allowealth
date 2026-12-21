import { beforeEach, describe, expect, it } from 'bun:test';
import { resetCacheManager } from '@/lib/cache';
import { createMemoryDb, seedWorkspaceOwner } from '@/db/test-helpers/memory-db';
import type { MemoryDb } from '@/db/test-helpers/memory-db';
import { getCurrentDateISO } from '@/lib/utils/date';
import {
  FIXTURE_USER,
  FIXTURE_WORKSPACE,
  seedAccount,
  seedCategory,
} from '@/services/test-helpers/money-fixtures';
import { RecurringOccurrenceService } from '@/services/recurring-occurrence.service';
import { RecurringTemplateService } from '@/services/recurring-template.service';

const today = getCurrentDateISO('UTC');
const [year, month] = today.split('-').map(Number);
const firstOfMonth = `${today.slice(0, 7)}-01`;

function seedOccurrence(raw: MemoryDb['raw'], templateId: string, number: number, status: string) {
  raw.run(
    `INSERT INTO recurring_occurrences (id, template_id, workspace_id, due_date, occurrence_number, status)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [`occ-${templateId}-${number}`, templateId, FIXTURE_WORKSPACE, firstOfMonth, number, status]
  );
}

function seedTemplate(raw: MemoryDb['raw'], id: string, status: string) {
  raw.run(
    `INSERT INTO recurring_templates (id, workspace_id, created_by_user_id, name, type, amount, currency,
       category_id, account_id, day_of_month, frequency, interval_count, start_date, status)
     VALUES (?, ?, ?, ?, 'expense', '100', 'USD', 'food', 'acc', 1, 'monthly', 1, ?, ?)`,
    [id, FIXTURE_WORKSPACE, FIXTURE_USER, `Sample ${id}`, firstOfMonth, status]
  );
  seedOccurrence(raw, id, 1, 'skipped');
}

describe('cancelled recurring templates', () => {
  let memory: MemoryDb;

  beforeEach(() => {
    resetCacheManager();
    memory = createMemoryDb();
    seedWorkspaceOwner(memory.raw, FIXTURE_WORKSPACE, FIXTURE_USER);
    seedAccount(memory.raw, 'acc');
    seedCategory(memory.raw, 'food');
    for (const status of ['active', 'paused', 'completed', 'cancelled']) {
      seedTemplate(memory.raw, status, status);
    }
    seedOccurrence(memory.raw, 'cancelled', 2, 'confirmed');
  });

  it('hideCancelled drops only cancelled templates from the list', async () => {
    const service = new RecurringTemplateService(memory.db);
    const ids = async (hideCancelled: boolean) =>
      (await service.findAll(FIXTURE_WORKSPACE, { hideCancelled })).templates
        .map((template) => template.id)
        .sort();

    expect(await ids(true)).toEqual(['active', 'completed', 'paused']);
    expect(await ids(false)).toEqual(['active', 'cancelled', 'completed', 'paused']);
  });

  it('hideCancelled drops the open calendar items of cancelled templates, not their payments', async () => {
    const service = new RecurringOccurrenceService(memory.db);
    const itemsOf = async (templateId: string, hideCancelled: boolean) =>
      (await service.getCalendarData(FIXTURE_WORKSPACE, year, month, { hideCancelled }))
        .flatMap((day) => day.occurrences)
        .filter((occurrence) => occurrence.template_id === templateId)
        .map((occurrence) => occurrence.status)
        .sort();

    expect(await itemsOf('cancelled', true)).toEqual(['confirmed']);
    expect(await itemsOf('cancelled', false)).toEqual(['confirmed', 'skipped']);
    expect(await itemsOf('paused', true)).toContain('skipped');
  });
});
