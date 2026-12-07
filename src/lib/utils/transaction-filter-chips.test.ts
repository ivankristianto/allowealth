import { describe, expect, test } from 'bun:test';
import { buildFilterChips, matchingSummary } from './transaction-filter-chips';

const names = {
  categories: [
    { id: 'c1', name: 'Groceries' },
    { id: 'c2', name: 'Transport' },
  ],
  accounts: [{ id: 'a1', name: 'Cash wallet' }],
  members: [{ id: 'u1', name: 'Bea' }],
};

describe('buildFilterChips', () => {
  test('is empty with no filters', () => {
    expect(buildFilterChips({}, names)).toEqual([]);
  });

  test('gives one chip per value, in toolbar order', () => {
    const chips = buildFilterChips(
      { search: ' bakery ', categoryIds: ['c1', 'c2'], accountIds: ['a1'], userId: 'u1' },
      names
    );
    expect(chips.map((chip) => `${chip.label}:${chip.name}`)).toEqual([
      'Search:bakery',
      'Category:Groceries',
      'Category:Transport',
      'Account:Cash wallet',
      'Member:Bea',
    ]);
    expect(chips[1]).toMatchObject({ param: 'category_ids', value: 'c1' });
  });

  test('keeps a lone account_id from a link, unless the list repeats it', () => {
    expect(buildFilterChips({ accountId: 'a1' }, names)).toEqual([
      { param: 'account_id', value: 'a1', label: 'Account', name: 'Cash wallet' },
    ]);
    expect(buildFilterChips({ accountId: 'a1', accountIds: ['a1'] }, names)).toHaveLength(1);
  });

  test('names an id the lists do not hold "Unknown"', () => {
    expect(buildFilterChips({ categoryIds: ['gone'] }, names)[0].name).toBe('Unknown');
  });
});

describe('matchingSummary', () => {
  const days = {
    '2026-12-01': { total: 10.1, count: 2 },
    '2026-12-02': { total: 0.2, count: 1 },
  };

  test('sums every day while a filter narrows the list', () => {
    expect(matchingSummary({ userId: 'u1' }, 3, days)).toEqual({ count: 3, total: 10.3 });
    expect(matchingSummary({ categoryIds: ['c1'] }, 3, days)).toEqual({ count: 3, total: 10.3 });
  });

  test('stays off for the whole month or without day totals', () => {
    expect(matchingSummary({ categoryIds: [], search: '' }, 3, days)).toBeUndefined();
    expect(matchingSummary({ search: 'bakery' }, 0, undefined)).toBeUndefined();
  });
});
