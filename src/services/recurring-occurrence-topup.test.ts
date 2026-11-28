import { beforeEach, describe, expect, it } from 'bun:test';
import {
  CacheKeys,
  CacheTags,
  getCacheManager,
  invalidateTags,
  resetCacheManager,
} from '@/lib/cache';
import { createMemoryDb, seedWorkspaceOwner } from '@/db/test-helpers/memory-db';
import type { MemoryDb } from '@/db/test-helpers/memory-db';
import { runWithTokenActor } from '@/lib/token-actor';
import { getCurrentDateISO, secondsUntilEndOfWorkspaceDay } from '@/lib/utils/date';
import {
  FIXTURE_USER,
  FIXTURE_WORKSPACE,
  seedAccount,
  seedCategory,
} from './test-helpers/money-fixtures';
import { RecurringOccurrenceService } from './recurring-occurrence.service';

const READ_ONLY_ACTOR = {
  kind: 'app_password' as const,
  tokenId: 'pat-read-only',
  tokenName: 'Reader',
  userId: FIXTURE_USER,
  workspaceId: FIXTURE_WORKSPACE,
  limits: {},
};

function isoMonthsAgo(months: number, day = 5): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months, day))
    .toISOString()
    .slice(0, 10);
}

function seedTemplate(raw: MemoryDb['raw'], id: string, startDate: string) {
  raw.run(
    `INSERT INTO recurring_templates (id, workspace_id, created_by_user_id, name, type, amount, currency,
       category_id, account_id, day_of_month, frequency, interval_count, start_date, status)
     VALUES (?, ?, ?, ?, 'expense', '100', 'USD', 'food', 'acc', 5, 'monthly', 1, ?, 'active')`,
    [id, FIXTURE_WORKSPACE, FIXTURE_USER, `Bill ${id}`, startDate]
  );
}

const occurrenceCount = (raw: MemoryDb['raw'], templateId: string) =>
  (
    raw
      .query('SELECT COUNT(*) AS n FROM recurring_occurrences WHERE template_id = ?')
      .get(templateId) as { n: number }
  ).n;

describe('RecurringOccurrenceService occurrence top-up', () => {
  let memory: MemoryDb;
  let service: RecurringOccurrenceService;
  const today = getCurrentDateISO('UTC');

  beforeEach(() => {
    resetCacheManager();
    memory = createMemoryDb();
    seedWorkspaceOwner(memory.raw, FIXTURE_WORKSPACE, FIXTURE_USER);
    seedAccount(memory.raw, 'acc');
    seedCategory(memory.raw, 'food');
    service = new RecurringOccurrenceService(memory.db);
  });

  it('lists unpaid bills from months nobody generated', async () => {
    seedTemplate(memory.raw, 'rent', isoMonthsAgo(3));
    expect(occurrenceCount(memory.raw, 'rent')).toBe(0);

    const { occurrences } = await service.findPending(FIXTURE_WORKSPACE, {
      status: 'pending',
      due_before: today,
    });

    expect(occurrences.length).toBeGreaterThanOrEqual(3);
    expect(occurrences.every((occurrence) => occurrence.due_date <= today)).toBe(true);
    expect(occurrenceCount(memory.raw, 'rent')).toBeGreaterThan(occurrences.length);
  });

  it('tops up once per workspace day using CacheManager and survives workspace tag invalidation', async () => {
    await service.getStats(FIXTURE_WORKSPACE);
    const markerKey = CacheKeys.recurringTopUp(FIXTURE_WORKSPACE, today);
    expect(await getCacheManager().get<boolean>(markerKey)).toBe(true);

    seedTemplate(memory.raw, 'late', isoMonthsAgo(1));
    await invalidateTags([CacheTags.workspace(FIXTURE_WORKSPACE)]);

    await service.getStats(FIXTURE_WORKSPACE);
    expect(occurrenceCount(memory.raw, 'late')).toBe(0);

    resetCacheManager();
    await service.getStats(FIXTURE_WORKSPACE);
    expect(occurrenceCount(memory.raw, 'late')).toBeGreaterThan(0);
  });

  it('does not insert occurrences or set the marker during token-authenticated reads', async () => {
    seedTemplate(memory.raw, 'rent', isoMonthsAgo(2));
    const [year, month] = today.split('-').map(Number);

    await runWithTokenActor(READ_ONLY_ACTOR, async () => {
      await service.findPending(FIXTURE_WORKSPACE, { status: 'pending' });
      await service.getCalendarData(FIXTURE_WORKSPACE, year, month);
      await service.getStats(FIXTURE_WORKSPACE);
      await service.getMonthlySummary(FIXTURE_WORKSPACE);
    });

    expect(occurrenceCount(memory.raw, 'rent')).toBe(0);
    expect(
      await getCacheManager().get<boolean>(CacheKeys.recurringTopUp(FIXTURE_WORKSPACE, today))
    ).toBeNull();

    // A subsequent session read still tops up normally.
    await service.findPending(FIXTURE_WORKSPACE, { status: 'pending' });
    expect(occurrenceCount(memory.raw, 'rent')).toBeGreaterThan(0);
  });
});

describe('secondsUntilEndOfWorkspaceDay', () => {
  it('returns remaining seconds until midnight in the workspace timezone', () => {
    expect(secondsUntilEndOfWorkspaceDay('UTC', new Date('2026-06-15T00:00:00Z'))).toBe(86_400);
    expect(secondsUntilEndOfWorkspaceDay('UTC', new Date('2026-06-15T23:59:59Z'))).toBe(1);
    expect(secondsUntilEndOfWorkspaceDay('Asia/Jakarta', new Date('2026-06-15T16:00:00Z'))).toBe(
      3_600
    );
  });
});
