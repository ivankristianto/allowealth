import { describe, expect, it } from 'bun:test';
import {
  CATEGORY_COLORS,
  CATEGORY_COLOR_KEYS,
  CATEGORY_COLOR_OPTIONS,
  DEFAULT_CATEGORY_COLOR,
  UNCATEGORIZED_BG,
  categoryColorClasses,
  categoryColorLabel,
  categoryColorVar,
  isCategoryColorKey,
  resolveCategoryColor,
} from './category-colors';

const DEFAULT_CLASSES = { bg: 'bg-ink-muted', fg: 'text-on-ink-muted' };

describe('category colours', () => {
  it('maps every stored key to Allowealth classes', () => {
    expect(categoryColorClasses(CATEGORY_COLORS.gray)).toEqual({
      bg: 'bg-ink-muted',
      fg: 'text-on-ink-muted',
    });
    expect(categoryColorClasses(CATEGORY_COLORS.rose)).toEqual({
      bg: 'bg-danger',
      fg: 'text-on-danger',
    });
    expect(categoryColorClasses(CATEGORY_COLORS.slate)).toEqual({
      bg: 'bg-primary',
      fg: 'text-on-primary',
    });
  });

  it('keeps the stored keys as they are in the database', () => {
    expect(Object.values(CATEGORY_COLORS)).toEqual([
      'bg-primary',
      'bg-secondary',
      'bg-accent',
      'bg-neutral',
      'bg-success',
      'bg-warning',
      'bg-error',
      'bg-info',
    ]);
    expect(DEFAULT_CATEGORY_COLOR).toBe('bg-neutral');
  });

  it('validates against the same keys the picker offers', () => {
    expect(CATEGORY_COLOR_KEYS).toEqual(Object.values(CATEGORY_COLORS));
    expect(CATEGORY_COLOR_OPTIONS.map((option) => option.key)).toEqual([...CATEGORY_COLOR_KEYS]);
  });

  it('renders an unknown stored value with the default colour', () => {
    for (const stored of ['bg-slate-500', '#123456', 'bg-danger', 'bg-x);background:url(//evil)']) {
      expect(categoryColorClasses(stored)).toEqual(DEFAULT_CLASSES);
      expect(categoryColorVar(stored)).toBe('var(--color-ink-muted)');
      expect(categoryColorLabel(stored)).toBe('Gray');
      expect(resolveCategoryColor(stored)).toBe(DEFAULT_CATEGORY_COLOR);
    }
  });

  it('renders an empty or missing value with the default colour', () => {
    for (const stored of ['', '  ', null, undefined]) {
      expect(categoryColorClasses(stored)).toEqual(DEFAULT_CLASSES);
    }
  });

  it('keeps the uncategorized placeholder', () => {
    expect(categoryColorClasses(UNCATEGORIZED_BG)).toEqual({
      bg: 'bg-surface-strong',
      fg: 'text-ink',
    });
    expect(categoryColorVar(UNCATEGORIZED_BG)).toBe('var(--color-surface-strong)');
  });

  it('labels and recognises keys', () => {
    expect(categoryColorLabel('bg-accent')).toBe('Forest Green');
    expect(isCategoryColorKey('bg-info')).toBe(true);
    expect(isCategoryColorKey('bg-danger')).toBe(false);
    expect(isCategoryColorKey('constructor')).toBe(false);
    expect(isCategoryColorKey(42)).toBe(false);
  });

  it('names the colour variable behind every key', () => {
    expect(categoryColorVar(CATEGORY_COLORS.gray)).toBe('var(--color-ink-muted)');
    expect(categoryColorVar(CATEGORY_COLORS.rose)).toBe('var(--color-danger)');
  });
});
