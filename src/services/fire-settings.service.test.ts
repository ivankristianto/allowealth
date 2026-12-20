import { beforeEach, describe, expect, test } from 'bun:test';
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
      classification_reviewed: [],
    });
  });

  test('a reclassified category or account loses its review, and only that one', async () => {
    const ws = fixture.workspaceId;
    const travel = fixture.addCategory({ name: 'Travel' });
    const dining = fixture.addCategory({ name: 'Dining' });
    const coins = fixture.addAccount({ name: 'Coins', type: 'other', balance: '100' });
    const keys = [
      `category:${travel}:consumption`,
      `category:${dining}:consumption`,
      `account:${coins}:other`,
    ];
    await service.update(ws, { classification_reviewed: keys });

    const categories = new CategoryService(fixture.memory.db);
    await categories.update(travel, ws, { name: 'Trips' });
    expect((await service.get(ws)).classification_reviewed).toEqual(keys);

    await categories.update(travel, ws, { intent: 'pass_through' });
    await new AccountService(fixture.memory.db).update(coins, ws, { type: 'gold' });
    expect((await service.get(ws)).classification_reviewed).toEqual([keys[1]]);
  });

  test('stores classification reviews apart from the plan, so a plan save keeps them', async () => {
    const reviewed = ['category:cat_1:consumption', 'account:acc-2:other'];
    await service.update(fixture.workspaceId, { classification_reviewed: reviewed });
    const updated = await service.update(fixture.workspaceId, { birth_year: 1990 });

    expect(updated.classification_reviewed).toEqual(reviewed);
    expect((await service.get(fixture.workspaceId)).classification_reviewed).toEqual(reviewed);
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
      'a review kept for a classification the check never lists',
      {
        classification_reviewed: ['category:cat_1:pass_through'],
      },
    ],
    ['a review key that is not a row', { classification_reviewed: ['note: groceries are fine'] }],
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
