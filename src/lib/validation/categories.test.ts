import { describe, expect, it } from 'bun:test';
import { parse, safeParse } from 'valibot';
import { CATEGORY_COLOR_KEYS, DEFAULT_CATEGORY_COLOR } from '@/lib/category-colors';
import { CATEGORY_ICON_KEYS } from '@/lib/utils/supportedCategoryIcons';
import { createCategoryAPISchema, createCategorySchema, updateCategorySchema } from './categories';

describe('category validation', () => {
  it('applies defaults for API category creation', () => {
    const parsed = parse(createCategoryAPISchema, {
      name: 'Salary',
      type: 'income',
    });

    expect(parsed).toEqual({
      name: 'Salary',
      type: 'income',
      income_source_type: 'other',
      description: null,
      icon: 'tag',
      color: DEFAULT_CATEGORY_COLOR,
    });
  });

  it('rejects an empty category name', () => {
    expect(() =>
      parse(createCategorySchema, {
        workspace_id: 'workspace-1',
        created_by_user_id: 'user-1',
        name: '',
        type: 'expense',
      })
    ).toThrow();
  });

  it('rejects invalid category types', () => {
    expect(() =>
      parse(createCategoryAPISchema, {
        name: 'Salary',
        type: 'refund',
      })
    ).toThrow();
  });

  it('allows nullable descriptions and optional fields on update', () => {
    const parsed = parse(updateCategorySchema, {
      description: '',
      is_active: false,
    });

    expect(parsed.description).toBeNull();
    expect(parsed.is_active).toBe(false);
  });

  it('accepts a colour on update', () => {
    const parsed = parse(updateCategorySchema, { color: 'bg-success' });

    expect(parsed.color).toBe('bg-success');
  });

  it('rejects an empty colour on update with the same message as create', () => {
    const createIssue = safeParse(createCategoryAPISchema, {
      name: 'Salary',
      type: 'income',
      color: '',
    }).issues?.[0];
    const updateIssue = safeParse(updateCategorySchema, { color: '' }).issues?.[0];

    expect(updateIssue?.message).toBe('Color is required');
    expect(updateIssue?.message).toBe(createIssue?.message);
    expect(updateIssue?.path?.[0]?.key).toBe('color');
  });

  it('rejects a non-string colour on update', () => {
    expect(safeParse(updateCategorySchema, { color: 42 }).success).toBe(false);
  });

  it('leaves colour unset when an update omits it', () => {
    const parsed = parse(updateCategorySchema, { name: 'Groceries' });

    expect('color' in parsed).toBe(false);
  });

  describe('colour allowlist', () => {
    const base = { name: 'Groceries', type: 'expense' as const };
    const unknownKeys = ['bg-slate-500', '#15803d', 'bg-danger', ' bg-info', 'BG-INFO'];

    for (const key of CATEGORY_COLOR_KEYS) {
      it(`accepts ${key} on create and update`, () => {
        expect(parse(createCategoryAPISchema, { ...base, color: key }).color).toBe(key);
        expect(
          parse(createCategorySchema, {
            ...base,
            workspace_id: 'workspace-1',
            created_by_user_id: 'user-1',
            color: key,
          }).color
        ).toBe(key);
        expect(parse(updateCategorySchema, { color: key }).color).toBe(key);
      });
    }

    for (const color of unknownKeys) {
      it(`rejects ${color} on create and update with one issue`, () => {
        for (const result of [
          safeParse(createCategoryAPISchema, { ...base, color }),
          safeParse(updateCategorySchema, { color }),
        ]) {
          expect(result.success).toBe(false);
          expect(result.issues).toHaveLength(1);
          expect(result.issues?.[0]?.path?.[0]?.key).toBe('color');
          expect(result.issues?.[0]?.message).toBe(
            `Color must be one of: ${CATEGORY_COLOR_KEYS.join(', ')}`
          );
        }
      });
    }

    it('reports an empty colour once, as required', () => {
      for (const result of [
        safeParse(createCategoryAPISchema, { ...base, color: '' }),
        safeParse(updateCategorySchema, { color: '' }),
      ]) {
        expect(result.issues).toHaveLength(1);
        expect(result.issues?.[0]?.message).toBe('Color is required');
      }
    });

    it('rejects a non-string colour on create', () => {
      const result = safeParse(createCategoryAPISchema, { ...base, color: 42 });

      expect(result.success).toBe(false);
      expect(result.issues?.[0]?.path?.[0]?.key).toBe('color');
    });
  });

  describe('icon allowlist', () => {
    const base = { name: 'Groceries', type: 'expense' as const };
    const iconMessage = `Icon must be one of: ${CATEGORY_ICON_KEYS.join(', ')}`;

    for (const icon of CATEGORY_ICON_KEYS) {
      it(`accepts ${icon} on create and update`, () => {
        expect(parse(createCategoryAPISchema, { ...base, icon }).icon).toBe(icon);
        expect(
          parse(createCategorySchema, {
            ...base,
            workspace_id: 'workspace-1',
            created_by_user_id: 'user-1',
            icon,
          }).icon
        ).toBe(icon);
        expect(parse(updateCategorySchema, { icon }).icon).toBe(icon);
      });
    }

    for (const icon of ['badge-percent', 'chart-column', 'Tag', ' tag', '<svg>']) {
      it(`rejects ${icon} on create and update with one issue`, () => {
        for (const result of [
          safeParse(createCategoryAPISchema, { ...base, icon }),
          safeParse(updateCategorySchema, { icon }),
        ]) {
          expect(result.success).toBe(false);
          expect(result.issues).toHaveLength(1);
          expect(result.issues?.[0]?.path?.[0]?.key).toBe('icon');
          expect(result.issues?.[0]?.message).toBe(iconMessage);
        }
      });
    }

    it('reports an empty icon once, as required', () => {
      for (const result of [
        safeParse(createCategoryAPISchema, { ...base, icon: '' }),
        safeParse(updateCategorySchema, { icon: '' }),
      ]) {
        expect(result.issues).toHaveLength(1);
        expect(result.issues?.[0]?.message).toBe('Icon is required');
      }
    });

    it('rejects a non-string icon on create and update', () => {
      for (const result of [
        safeParse(createCategoryAPISchema, { ...base, icon: 42 }),
        safeParse(updateCategorySchema, { icon: 42 }),
      ]) {
        expect(result.success).toBe(false);
        expect(result.issues?.[0]?.path?.[0]?.key).toBe('icon');
      }
    });

    it('defaults the icon on create and leaves it unset on update', () => {
      expect(parse(createCategoryAPISchema, base).icon).toBe('tag');
      expect('icon' in parse(updateCategorySchema, { name: 'Groceries' })).toBe(false);
    });
  });
});
