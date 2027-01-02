import { describe, expect, it } from 'bun:test';
import {
  DEFAULT_ACCOUNT_CATEGORIES,
  DEFAULT_CATEGORY_NAME_BY_TYPE,
  DEFAULT_TYPE_BY_CATEGORY_NAME,
  resolveAccountTypeForCategory,
} from './account-categories';

describe('default account category lookups', () => {
  it("maps the 'other' type to the 'Other' category, not a later category sharing the type", () => {
    expect(DEFAULT_CATEGORY_NAME_BY_TYPE.get('other')).toBe('Other');
  });

  it('maps every type to the first default category that declares it', () => {
    for (const [type, name] of DEFAULT_CATEGORY_NAME_BY_TYPE) {
      expect(DEFAULT_ACCOUNT_CATEGORIES.find((c) => c.legacyType === type)?.name).toBe(name);
    }
  });

  it('maps each default category name back to its type', () => {
    expect(DEFAULT_TYPE_BY_CATEGORY_NAME.get('Commodities & Precious Metals')).toBe('other');
    expect(DEFAULT_TYPE_BY_CATEGORY_NAME.get('Bank Account')).toBe('bank_account');
  });
});

const other = { name: 'Other', is_system: true, is_liability: false };
const custom = { name: 'Long-term holdings', is_system: false, is_liability: false };
const bank = { name: 'Bank Account', is_system: true, is_liability: false };

describe('resolveAccountTypeForCategory', () => {
  it('stores an explicit type on a category without a type of its own', () => {
    expect(resolveAccountTypeForCategory(other, 'gold')).toBe('gold');
    expect(resolveAccountTypeForCategory(custom, 'retirement', 'other')).toBe('retirement');
  });

  it('refuses an explicit type on a category that has its own', () => {
    expect(resolveAccountTypeForCategory(bank, 'gold')).toBeNull();
  });

  it('keeps the current explicit type when none is asked for', () => {
    expect(resolveAccountTypeForCategory(custom, undefined, 'gold')).toBe('gold');
    expect(resolveAccountTypeForCategory(custom, 'stock', 'gold')).toBe('gold');
    expect(resolveAccountTypeForCategory(bank, undefined, 'gold')).toBe('bank_account');
  });

  it('other clears an explicit type back to what the category gives', () => {
    expect(resolveAccountTypeForCategory(other, 'other', 'gold')).toBe('other');
    expect(resolveAccountTypeForCategory(custom, 'other', 'retirement')).toBe('other');
    expect(resolveAccountTypeForCategory(bank, 'other', 'gold')).toBe('bank_account');
  });
});
