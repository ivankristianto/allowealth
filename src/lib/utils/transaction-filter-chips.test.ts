import { describe, expect, test } from 'bun:test';
import { buildFilterChips } from './transaction-filter-chips';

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
