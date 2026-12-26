import { beforeEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import * as schema from '@/db/schema/sqlite';
import { resetCacheManager } from '@/lib/cache';
import { AccountService } from './account.service';
import { CategoryService } from './category.service';
import { FireSettingsService } from './fire-settings.service';
import { ServiceError } from './service-errors';
import { createFinanceFixture, type FinanceFixture } from './test-helpers/finance-fixtures';

describe('FireSettingsService', () => {
  let fixture: FinanceFixture;
  let service: FireSettingsService;

  beforeEach(() => {
    resetCacheManager();
    fixture = createFinanceFixture();
    service = new FireSettingsService(fixture.memory.db);
  });

  test('returns the documented defaults for a workspace that never saved settings', async () => {
    expect(await service.get(fixture.workspaceId)).toEqual({
      birth_year: null,
      target_fire_age: null,
      default_real_return_pct: '4.5',
      primary_swr_pct: '4.0',
      conservative_swr_pct: '3.5',
      emergency_fund_months: 12,
      default_fx_rate: null,
      target_mix: null,
      classification_reviewed: [],
    });
  });

  describe('classification reviews', () => {
    let travel: string;
    let dining: string;
    let coins: string;
    const keep = (key: string) => service.update(fixture.workspaceId, { keep_classification: key });
    const reviewed = async () => (await service.get(fixture.workspaceId)).classification_reviewed;

    beforeEach(() => {
      travel = fixture.addCategory({ name: 'Travel' });
      dining = fixture.addCategory({ name: 'Dining' });
      coins = fixture.addAccount({ name: 'Coins', type: 'other', balance: '100' });
    });

    test('kept rows survive a plan save and keeps sent together', async () => {
      await Promise.all([
        keep(`category:${travel}:consumption`),
        keep(`account:${coins}:other`),
        service.update(fixture.workspaceId, { birth_year: 1990 }),
      ]);

      expect(new Set(await reviewed())).toEqual(
        new Set([`category:${travel}:consumption`, `account:${coins}:other`])
      );
      expect((await service.get(fixture.workspaceId)).birth_year).toBe(1990);
    });

    test('refuses to keep a row that changed since the page loaded', async () => {
      await new CategoryService(fixture.memory.db).update(travel, fixture.workspaceId, {
        intent: 'pass_through',
      });

      await expect(keep(`category:${travel}:consumption`)).rejects.toMatchObject({
        statusCode: 409,
      });
      expect(await reviewed()).toEqual([]);
    });

    test('a reclassified row loses its review and comes back if it returns', async () => {
      const categories = new CategoryService(fixture.memory.db);
      await keep(`category:${travel}:consumption`);
      await keep(`category:${dining}:consumption`);
      await keep(`account:${coins}:other`);

      await categories.update(travel, fixture.workspaceId, { name: 'Trips' });
      expect(await reviewed()).toHaveLength(3);

      await categories.update(travel, fixture.workspaceId, { intent: 'pass_through' });
      await categories.update(travel, fixture.workspaceId, { intent: 'consumption' });
      await new AccountService(fixture.memory.db).update(coins, fixture.workspaceId, {
        type: 'gold',
      });
      expect(await reviewed()).toEqual([`category:${dining}:consumption`]);
    });

    test('ignores a whole list sent in place of one kept row', async () => {
      const updated = await service.update(fixture.workspaceId, {
        classification_reviewed: [`category:${travel}:consumption`],
      } as never);
      expect(updated.classification_reviewed).toEqual([]);
    });

    test('a keep prunes deleted accounts but keeps closed accounts and deleted categories', async () => {
      const box = fixture.addAccount({ name: 'Box', type: 'other', balance: '100' });
      await keep(`account:${coins}:other`);
      await keep(`account:${box}:other`);
      await keep(`category:${travel}:consumption`);
      await new CategoryService(fixture.memory.db).delete(travel, fixture.workspaceId);
      fixture.memory.db
        .update(schema.accounts)
        .set({ status: 'closed' })
        .where(eq(schema.accounts.id, box))
        .run();
      fixture.memory.db
        .update(schema.accounts)
        .set({ deleted_at: new Date() })
        .where(eq(schema.accounts.id, coins))
        .run();
      await keep(`category:${dining}:consumption`);

      expect(new Set(await reviewed())).toEqual(
        new Set([
          `account:${box}:other`,
          `category:${travel}:consumption`,
          `category:${dining}:consumption`,
        ])
      );
    });
  });

  test('a partial update keeps every other field', async () => {
    await service.update(fixture.workspaceId, { birth_year: 1990, target_fire_age: 50 });
    const updated = await service.update(fixture.workspaceId, { default_fx_rate: '16250.5' });

    expect(updated).toMatchObject({
      birth_year: 1990,
      target_fire_age: 50,
      default_fx_rate: '16250.5',
      primary_swr_pct: '4.0',
    });
    expect(await service.get(fixture.workspaceId)).toEqual(updated);
  });

  test('a null clears an optional field', async () => {
    await service.update(fixture.workspaceId, { default_fx_rate: '16000' });
    const cleared = await service.update(fixture.workspaceId, { default_fx_rate: null });
    expect(cleared.default_fx_rate).toBeNull();
  });

  const rejected: Array<[string, Record<string, unknown>]> = [
    ['a withdrawal rate of zero', { primary_swr_pct: '0' }],
    ['a withdrawal rate above 20', { conservative_swr_pct: '25' }],
    ['a numeric percentage instead of a decimal string', { default_real_return_pct: 4.5 }],
    ['a negative emergency fund', { emergency_fund_months: -1 }],
    ['a fractional target age', { target_fire_age: 48.5 }],
    ['a zero default rate', { default_fx_rate: '0' }],
    [
      'a review for a classification the check never lists',
      { keep_classification: 'category:c1:fixed_obligation' },
    ],
    ['a review key that is not a row', { keep_classification: 'note: groceries are fine' }],
  ];
  for (const [label, patch] of rejected) {
    test(`rejects ${label} and keeps what was stored`, async () => {
      await service.update(fixture.workspaceId, { birth_year: 1990 });
      await expect(service.update(fixture.workspaceId, patch as never)).rejects.toBeInstanceOf(
        ServiceError
      );
      expect((await service.get(fixture.workspaceId)).birth_year).toBe(1990);
    });
  }

  test('falls back to defaults when the stored value is not valid', async () => {
    fixture.memory.raw.run(
      `INSERT INTO workspace_meta (id, workspace_id, meta_key, meta_value) VALUES ('bad', ?, 'fire_settings', '{"primary_swr_pct":"lots"}')`,
      [fixture.workspaceId]
    );
    expect((await service.get(fixture.workspaceId)).primary_swr_pct).toBe('4.0');
  });

  test('settings belong to one workspace', async () => {
    const other = createFinanceFixture('ws-other', fixture.memory);
    await service.update(fixture.workspaceId, { birth_year: 1990 });
    expect((await service.get(other.workspaceId)).birth_year).toBeNull();
  });
});
