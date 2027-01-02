import { describe, expect, it, test } from 'bun:test';
import {
  buildFilterChips,
  countActiveSheetFilters,
  emptyNarrowingFilters,
  filtersOneAccount,
  matchingSummary,
  NARROWING_FILTER_KEYS,
  narrowingFiltersFrom,
  writeTransactionListParams,
} from './transaction-filter-chips';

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
      { search: ' bakery ', category_ids: ['c1', 'c2'], account_ids: ['a1'], user_id: 'u1' },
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
    expect(buildFilterChips({ account_id: 'a1' }, names)).toEqual([
      { param: 'account_id', value: 'a1', label: 'Account', name: 'Cash wallet' },
    ]);
    expect(buildFilterChips({ account_id: 'a1', account_ids: ['a1'] }, names)).toHaveLength(1);
  });

  test('names an id the lists do not hold "Unknown"', () => {
    expect(buildFilterChips({ category_ids: ['gone'] }, names)[0].name).toBe('Unknown');
  });
});

describe('filtersOneAccount', () => {
  it('is true for one account, from either parameter', () => {
    expect(filtersOneAccount({ account_id: 'a1' })).toBe(true);
    expect(filtersOneAccount({ account_ids: ['a1'] })).toBe(true);
    expect(filtersOneAccount({ account_id: 'a1', account_ids: ['a1'] })).toBe(true);
  });

  it('intersects the two parameters, as the service does', () => {
    expect(filtersOneAccount({ account_id: 'a1', account_ids: ['a1', 'a2'] })).toBe(true);
    expect(filtersOneAccount({ account_id: 'a1', account_ids: ['a2'] })).toBe(false);
  });

  it('is false with no account filter or with several accounts', () => {
    expect(filtersOneAccount(emptyNarrowingFilters())).toBe(false);
    expect(filtersOneAccount({ account_ids: ['a1', 'a2'] })).toBe(false);
  });
});

describe('matchingSummary', () => {
  const days = {
    '2026-12-01': { total: 10.1, count: 2 },
    '2026-12-02': { total: 0.2, count: 1 },
  };

  test('sums every day while a filter narrows the list', () => {
    expect(matchingSummary({ user_id: 'u1' }, 3, days)).toEqual({ count: 3, total: 10.3 });
    expect(matchingSummary({ category_ids: ['c1'] }, 3, days)).toEqual({ count: 3, total: 10.3 });
  });

  test('stays off for the whole month or without day totals', () => {
    expect(matchingSummary({ category_ids: [], search: '' }, 3, days)).toBeUndefined();
    expect(matchingSummary({ search: 'bakery' }, 0, undefined)).toBeUndefined();
  });
});

describe('countActiveSheetFilters', () => {
  const none = { search: '', categories: '', accounts: '', member: '' };

  it('is zero with nothing set', () => {
    expect(countActiveSheetFilters(none)).toBe(0);
  });

  it('counts each kind of filter once, however many values it holds', () => {
    expect(countActiveSheetFilters({ ...none, categories: 'a,b,c' })).toBe(1);
    expect(
      countActiveSheetFilters({ search: 'milk', categories: 'a', accounts: 'b', member: 'u1' })
    ).toBe(4);
  });
});

describe('NARROWING_FILTER_KEYS', () => {
  it('has an empty value for every key and nothing else', () => {
    expect(Object.keys(emptyNarrowingFilters()).sort()).toEqual([...NARROWING_FILTER_KEYS].sort());
    expect(
      matchingSummary(emptyNarrowingFilters(), 3, { '2026-12-04': { total: 1 } } as never)
    ).toBeUndefined();
  });
});

describe('narrowingFiltersFrom', () => {
  it('reads every narrowing filter from the URL and ignores the rest', () => {
    const params = new URLSearchParams('type=income&search=milk&category_ids=c1,,c2&user_id=u1');
    expect(narrowingFiltersFrom(params)).toEqual({
      ...emptyNarrowingFilters(),
      search: 'milk',
      category_ids: ['c1', 'c2'],
      user_id: 'u1',
    });
  });
});

describe('writeTransactionListParams', () => {
  it('round-trips the list a page address shows and drops what is off', () => {
    const params = new URLSearchParams('type=income&user_id=old&page=9&keep=1');
    writeTransactionListParams(params, {
      ...emptyNarrowingFilters(),
      type: 'expense',
      month: '11-2026',
      search: 'a&b',
      category_ids: ['c1', 'c2'],
      page: 3,
    });
    expect(Object.fromEntries(params)).toEqual({
      keep: '1',
      type: 'expense',
      month: '11-2026',
      search: 'a&b',
      category_ids: 'c1,c2',
      page: '3',
    });
    expect(narrowingFiltersFrom(params)).toMatchObject({
      search: 'a&b',
      category_ids: ['c1', 'c2'],
    });
  });
});
