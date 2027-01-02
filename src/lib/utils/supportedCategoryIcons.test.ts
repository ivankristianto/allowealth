import { describe, expect, it } from 'bun:test';
import { HeartPulse, PiggyBank, ShoppingBasket, Tag, Tv } from '@lucide/astro';
import { DEFAULT_EXPENSE_CATEGORIES } from '@/lib/constants/default-categories';
import { CATEGORY_STYLES } from '@/db/seed/data/categories';
import { resolveCategoryIconComponent } from './categoryIconRegistry';
import {
  CATEGORY_ICON_KEYS,
  DEFAULT_CATEGORY_ICON,
  SUPPORTED_CATEGORY_ICONS,
  isCategoryIconKey,
  resolveCategoryIcon,
} from './supportedCategoryIcons';

describe('supported category icons', () => {
  it('lists each key once, in picker order', () => {
    expect(new Set(CATEGORY_ICON_KEYS).size).toBe(CATEGORY_ICON_KEYS.length);
    expect(CATEGORY_ICON_KEYS).toEqual(SUPPORTED_CATEGORY_ICONS.map((icon) => icon.value));
    expect(DEFAULT_CATEGORY_ICON).toBe('tag');
  });

  it('gives every key its own component, never the fallback', () => {
    const sentinel = (() => null) as unknown as typeof Tag;
    for (const key of CATEGORY_ICON_KEYS) {
      expect(resolveCategoryIconComponent(key, sentinel)).not.toBe(sentinel);
    }
  });

  it('includes the icons onboarding already stores', () => {
    for (const { icon } of DEFAULT_EXPENSE_CATEGORIES) {
      expect(isCategoryIconKey(icon)).toBe(true);
    }
    expect(resolveCategoryIconComponent('tv')).toBe(Tv);
    expect(resolveCategoryIconComponent('piggy-bank')).toBe(PiggyBank);
    expect(resolveCategoryIconComponent('heart-pulse')).toBe(HeartPulse);
  });

  it('seeds only listed icons', () => {
    for (const { icon } of Object.values(CATEGORY_STYLES)) {
      expect(isCategoryIconKey(icon)).toBe(true);
    }
  });

  it('recognises keys exactly', () => {
    expect(isCategoryIconKey('shopping-basket')).toBe(true);
    expect(isCategoryIconKey('ShoppingBasket')).toBe(false);
    expect(isCategoryIconKey('badge-percent')).toBe(false);
    expect(isCategoryIconKey('constructor')).toBe(false);
    expect(isCategoryIconKey(42)).toBe(false);
  });

  it('resolves legacy spellings to a key and anything else to the default', () => {
    expect(resolveCategoryIcon('ShoppingBasket')).toBe('shopping-basket');
    expect(resolveCategoryIcon('shopping_basket')).toBe('shopping-basket');
    for (const stored of ['badge-percent', 'does-not-exist', '', '  ', null, undefined]) {
      expect(resolveCategoryIcon(stored)).toBe(DEFAULT_CATEGORY_ICON);
    }
  });

  it('renders an unknown stored icon with the default component', () => {
    expect(resolveCategoryIconComponent('badge-percent')).toBe(Tag);
    expect(resolveCategoryIconComponent('ShoppingBasket')).toBe(ShoppingBasket);
  });
});
