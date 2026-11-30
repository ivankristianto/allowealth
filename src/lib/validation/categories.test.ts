import { describe, expect, it } from 'bun:test';
import { parse, safeParse } from 'valibot';
import { DEFAULT_CATEGORY_COLOR } from '@/lib/category-colors';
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
});
