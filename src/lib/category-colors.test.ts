import { describe, expect, it } from 'bun:test';
import {
  CATEGORY_COLORS,
  DEFAULT_CATEGORY_COLOR,
  categoryColorClasses,
  categoryColorLabel,
  categoryColorVar,
  isCategoryColorKey,
} from './category-colors';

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

  it('passes other classes through with matching text', () => {
    expect(categoryColorClasses('bg-danger/20')).toEqual({
      bg: 'bg-danger/20',
      fg: 'text-on-danger',
    });
    expect(categoryColorClasses('bg-surface-strong')).toEqual({
      bg: 'bg-surface-strong',
      fg: 'text-ink',
    });
    expect(categoryColorClasses(undefined)).toEqual({ bg: '', fg: 'text-ink' });
  });

  it('labels and recognises keys', () => {
    expect(categoryColorLabel('bg-accent')).toBe('Forest Green');
    expect(categoryColorLabel('#123456')).toBe('#123456');
    expect(isCategoryColorKey('bg-info')).toBe(true);
    expect(isCategoryColorKey('bg-danger')).toBe(false);
  });

  it('names the colour variable behind a key or class', () => {
    expect(categoryColorVar(CATEGORY_COLORS.gray)).toBe('var(--color-ink-muted)');
    expect(categoryColorVar('bg-surface-strong')).toBe('var(--color-surface-strong)');
    expect(categoryColorVar('#123456')).toBe('transparent');
    expect(categoryColorVar('bg-x);background:url(//evil)')).toBe('transparent');
  });
});
