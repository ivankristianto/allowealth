import { beforeEach, describe, expect, test } from 'bun:test';
import { resetCacheManager } from '@/lib/cache';
import {
  CATEGORY_COLOR_KEYS,
  DEFAULT_CATEGORY_COLOR,
  categoryColorClasses,
  categoryColorLabel,
  categoryColorVar,
} from '@/lib/category-colors';
import { createMemoryDb, seedWorkspaceOwner } from '@/db/test-helpers/memory-db';
import type { MemoryDb } from '@/db/test-helpers/memory-db';
import { CategoryService } from './category.service';

const WORKSPACE = 'ws-colours';
const USER = 'user-colours';
const LEGACY_COLOR = 'bg-slate-500';

function storedColor(raw: MemoryDb['raw'], id: string): string {
  return (
    raw.query('SELECT color FROM budget_categories WHERE id = ?').get(id) as { color: string }
  ).color;
}

describe('CategoryService colours on a real database', () => {
  let memory: MemoryDb;
  let service: CategoryService;

  beforeEach(() => {
    resetCacheManager();
    memory = createMemoryDb();
    seedWorkspaceOwner(memory.raw, WORKSPACE, USER);
    // A row saved before create and update checked the colour against the list
    memory.raw.run(
      `INSERT INTO budget_categories (id, workspace_id, created_by_user_id, name, type, color)
       VALUES ('legacy', ?, ?, 'Legacy Colour', 'expense', ?)`,
      [WORKSPACE, USER, LEGACY_COLOR]
    );
    service = new CategoryService(memory.db);
  });

  test('reads a category holding an unknown colour and renders it with the default', async () => {
    const category = await service.findById('legacy', WORKSPACE);
    const listed = await service.findAll(WORKSPACE);

    expect(category?.color).toBe(LEGACY_COLOR);
    expect(listed.find((row: { id: string }) => row.id === 'legacy')?.color).toBe(LEGACY_COLOR);
    expect(categoryColorClasses(category?.color)).toEqual(
      categoryColorClasses(DEFAULT_CATEGORY_COLOR)
    );
    expect(categoryColorVar(category?.color)).toBe(categoryColorVar(DEFAULT_CATEGORY_COLOR));
    expect(categoryColorLabel(category?.color)).toBe('Gray');
  });

  test('keeps the unknown colour on an update that leaves colour out', async () => {
    const updated = await service.update('legacy', WORKSPACE, { name: 'Renamed Legacy' });

    expect(updated?.name).toBe('Renamed Legacy');
    expect(storedColor(memory.raw, 'legacy')).toBe(LEGACY_COLOR);
  });

  test('rejects an unknown colour on update and leaves the row as it was', async () => {
    await expect(service.update('legacy', WORKSPACE, { color: '#15803d' })).rejects.toThrow(
      'Color must be one of:'
    );

    expect(storedColor(memory.raw, 'legacy')).toBe(LEGACY_COLOR);
  });

  test('replaces an unknown colour with an allowed one', async () => {
    await service.update('legacy', WORKSPACE, { color: 'bg-info' });

    expect(storedColor(memory.raw, 'legacy')).toBe('bg-info');
  });

  test('stores every allowed key on create', async () => {
    for (const color of CATEGORY_COLOR_KEYS) {
      const created = await service.create({
        workspace_id: WORKSPACE,
        created_by_user_id: USER,
        name: `Colour ${color}`,
        type: 'expense',
        color,
      });

      expect(storedColor(memory.raw, created.id)).toBe(color);
    }
  });

  test('rejects an unknown colour on create without writing a row', async () => {
    await expect(
      service.create({
        workspace_id: WORKSPACE,
        created_by_user_id: USER,
        name: 'Unknown Colour',
        type: 'expense',
        color: LEGACY_COLOR,
      })
    ).rejects.toThrow('Color must be one of:');

    const row = memory.raw
      .query(`SELECT COUNT(*) AS n FROM budget_categories WHERE name = 'Unknown Colour'`)
      .get() as { n: number };
    expect(row.n).toBe(0);
  });
});
