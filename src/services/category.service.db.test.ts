import { beforeEach, describe, expect, test } from 'bun:test';
import { resetCacheManager } from '@/lib/cache';
import {
  CATEGORY_COLOR_KEYS,
  DEFAULT_CATEGORY_COLOR,
  categoryColorClasses,
  categoryColorLabel,
  categoryColorVar,
} from '@/lib/category-colors';
import {
  CATEGORY_ICON_KEYS,
  DEFAULT_CATEGORY_ICON,
  resolveCategoryIcon,
} from '@/lib/utils/supportedCategoryIcons';
import { createMemoryDb, seedWorkspaceOwner } from '@/db/test-helpers/memory-db';
import type { MemoryDb } from '@/db/test-helpers/memory-db';
import { CategoryService } from './category.service';

const WORKSPACE = 'ws-colours';
const USER = 'user-colours';
const LEGACY_COLOR = 'bg-slate-500';
const LEGACY_ICON = 'badge-percent';

function storedIcon(raw: MemoryDb['raw'], id: string): string {
  return (raw.query('SELECT icon FROM budget_categories WHERE id = ?').get(id) as { icon: string })
    .icon;
}

function storedColor(raw: MemoryDb['raw'], id: string): string {
  return (
    raw.query('SELECT color FROM budget_categories WHERE id = ?').get(id) as { color: string }
  ).color;
}

describe('CategoryService intent on a real database', () => {
  let memory: MemoryDb;
  let service: CategoryService;

  beforeEach(() => {
    resetCacheManager();
    memory = createMemoryDb();
    seedWorkspaceOwner(memory.raw, WORKSPACE, USER);
    service = new CategoryService(memory.db);
  });

  const storedIntent = (id: string) =>
    (
      memory.raw.query('SELECT intent FROM budget_categories WHERE id = ?').get(id) as {
        intent: string;
      }
    ).intent;

  test('a category created without an intent is consumption', async () => {
    const category = await service.create({
      workspace_id: WORKSPACE,
      created_by_user_id: USER,
      name: 'Groceries',
      type: 'expense',
    });
    expect(category.intent).toBe('consumption');
  });

  test('a row inserted without the column, as before the migration, reads as consumption', async () => {
    memory.raw.run(
      `INSERT INTO budget_categories (id, workspace_id, created_by_user_id, name, type)
       VALUES ('old', ?, ?, 'Old Category', 'expense')`,
      [WORKSPACE, USER]
    );
    expect((await service.findById('old', WORKSPACE))?.intent).toBe('consumption');
  });

  test('create and update store each intent', async () => {
    const category = await service.create({
      workspace_id: WORKSPACE,
      created_by_user_id: USER,
      name: 'Pension Fund',
      type: 'expense',
      intent: 'forced_savings',
    });
    expect(storedIntent(category.id)).toBe('forced_savings');

    for (const intent of ['pass_through', 'fixed_obligation', 'consumption'] as const) {
      const updated = await service.update(category.id, WORKSPACE, { intent });
      expect(updated?.intent).toBe(intent);
    }
  });

  test('an update that leaves the intent out keeps it', async () => {
    const category = await service.create({
      workspace_id: WORKSPACE,
      created_by_user_id: USER,
      name: 'Work Travel',
      type: 'expense',
      intent: 'pass_through',
    });
    await service.update(category.id, WORKSPACE, { name: 'Work Trips' });
    expect(storedIntent(category.id)).toBe('pass_through');
  });

  test('rejects an unknown intent', async () => {
    const attempt = service.create({
      workspace_id: WORKSPACE,
      created_by_user_id: USER,
      name: 'Mystery',
      type: 'expense',
      intent: 'investment' as never,
    });
    await expect(attempt).rejects.toThrow();
  });
});

describe('CategoryService colours on a real database', () => {
  let memory: MemoryDb;
  let service: CategoryService;

  beforeEach(() => {
    resetCacheManager();
    memory = createMemoryDb();
    seedWorkspaceOwner(memory.raw, WORKSPACE, USER);
    // A row saved before create and update checked the colour against the list
    memory.raw.run(
      `INSERT INTO budget_categories (id, workspace_id, created_by_user_id, name, type, color, icon)
       VALUES ('legacy', ?, ?, 'Legacy Colour', 'expense', ?, ?)`,
      [WORKSPACE, USER, LEGACY_COLOR, LEGACY_ICON]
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

  test('reads a category holding an unknown icon and resolves it to the default', async () => {
    const category = await service.findById('legacy', WORKSPACE);

    expect(category?.icon).toBe(LEGACY_ICON);
    expect(resolveCategoryIcon(category?.icon)).toBe(DEFAULT_CATEGORY_ICON);
  });

  test('keeps the unknown colour and icon on an update that leaves both out', async () => {
    const updated = await service.update('legacy', WORKSPACE, { name: 'Renamed Legacy' });

    expect(updated?.name).toBe('Renamed Legacy');
    expect(storedColor(memory.raw, 'legacy')).toBe(LEGACY_COLOR);
    expect(storedIcon(memory.raw, 'legacy')).toBe(LEGACY_ICON);
  });

  test('rejects an unknown icon on update and leaves the row as it was', async () => {
    await expect(service.update('legacy', WORKSPACE, { icon: 'chart-column' })).rejects.toThrow(
      'Icon must be one of:'
    );

    expect(storedIcon(memory.raw, 'legacy')).toBe(LEGACY_ICON);
  });

  test('stores every allowed icon on create', async () => {
    for (const icon of CATEGORY_ICON_KEYS) {
      const created = await service.create({
        workspace_id: WORKSPACE,
        created_by_user_id: USER,
        name: `Icon ${icon}`,
        type: 'expense',
        icon,
      });

      expect(storedIcon(memory.raw, created.id)).toBe(icon);
    }
  });

  test('seeds onboarding categories with listed icons', async () => {
    memory.raw.run(`DELETE FROM budget_categories`);
    await service.seedDefaultExpenseCategories(WORKSPACE, USER);

    const icons = (
      memory.raw.query('SELECT icon FROM budget_categories').all() as { icon: string }[]
    ).map((row) => row.icon);
    expect(icons.length).toBeGreaterThan(0);
    expect(icons.every((icon) => (CATEGORY_ICON_KEYS as readonly string[]).includes(icon))).toBe(
      true
    );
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
