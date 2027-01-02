import { describe, expect, it } from 'bun:test';
import {
  filterOptionsFrom,
  monthOptions,
  selectedFiltersFrom,
  selectedMonthFrom,
} from './accounts-view.service';

const today = { year: 2026, month: 12 };

describe('selectedMonthFrom', () => {
  it('reads year and month, and treats this month as live', () => {
    expect(selectedMonthFrom(new URLSearchParams('year=2026&month=9'), today)).toEqual({
      year: 2026,
      month: 9,
      isCurrent: false,
    });
    expect(selectedMonthFrom(new URLSearchParams('year=2026&month=12'), today).isCurrent).toBe(
      true
    );
  });

  it('falls back to today for a missing or broken month', () => {
    for (const query of [
      '',
      'year=2026',
      'year=2026&month=13',
      'year=x&month=1',
      'year=0&month=1',
      'year=99999&month=1',
    ]) {
      expect(selectedMonthFrom(new URLSearchParams(query), today)).toEqual({
        ...today,
        isCurrent: true,
      });
    }
  });
});

describe('monthOptions', () => {
  it('lists months newest first and adds an older selected month', () => {
    const options = monthOptions(today, { year: 2020, month: 3 });
    expect(options[0].value).toBe('2026-12');
    expect(options.at(-1)?.value).toBe('2020-03');
    expect(options.filter((option) => option.value === '2020-03')).toHaveLength(1);
  });
});

describe('selectedFiltersFrom', () => {
  it('reads repeated params once each and drops unknown currencies and categories', () => {
    const query = new URLSearchParams(
      'currency=IDR&currency=USD&currency=IDR&currency=XYZ&categoryId=cat-a&categoryId=gone'
    );
    expect(selectedFiltersFrom(query, new Set(['cat-a', 'cat-b']))).toEqual({
      currencies: ['IDR', 'USD'],
      categoryIds: ['cat-a'],
    });
  });
});

describe('filterOptionsFrom', () => {
  const categories = [
    { id: 'cat-a', name: 'Savings' },
    { id: 'cat-b', name: 'Bonds' },
    { id: 'cat-c', name: 'Unused' },
  ];

  it('offers only what the accounts use, keeping a selection the accounts no longer use', () => {
    const options = filterOptionsFrom(
      [
        { currency: 'USD', category_id: 'cat-b' },
        { currency: 'IDR', category_id: null },
        { currency: 'IDR', category_id: 'cat-a' },
      ],
      categories,
      { currencies: ['EUR'], categoryIds: ['cat-c'] }
    );
    expect(options.currencies.map((option) => option.value)).toEqual(['EUR', 'IDR', 'USD']);
    expect(options.categories).toEqual([
      { value: 'cat-a', label: 'Savings' },
      { value: 'cat-b', label: 'Bonds' },
      { value: 'cat-c', label: 'Unused' },
    ]);
  });
});
