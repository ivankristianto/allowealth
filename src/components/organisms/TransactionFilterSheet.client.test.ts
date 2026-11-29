import { describe, expect, it } from 'bun:test';
import { countActiveSheetFilters } from './TransactionFilterSheet.client';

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
