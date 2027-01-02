import { describe, expect, it } from 'bun:test';
import {
  fireRangeHref,
  fireRangeLabel,
  fireRangeMonthCount,
  fireRangeMonthOptions,
  resolveFireRange,
} from './report-range';

const resolve = (query: string) => resolveFireRange(new URLSearchParams(query), '2026-12');

describe('resolveFireRange', () => {
  it('defaults to the twelve full months before the current one', () => {
    expect(resolve('')).toMatchObject({
      preset: 12,
      startMonth: '2025-12',
      endMonth: '2026-11',
      start_date: '2025-12-01',
      end_date: '2026-11-30',
      label: 'December 2025 to November 2026',
      rejected: false,
    });
  });

  it('reads a preset', () => {
    expect(resolve('months=3')).toMatchObject({
      preset: 3,
      startMonth: '2026-09',
      endMonth: '2026-11',
    });
    expect(resolve('months=24')).toMatchObject({ preset: 24, startMonth: '2024-12' });
  });

  it('reads a custom range, which may include the current month', () => {
    expect(resolve('start=2026-02&end=2026-12')).toMatchObject({
      preset: null,
      start_date: '2026-02-01',
      end_date: '2026-12-31',
      rejected: false,
    });
    expect(resolve('start=2024-02&end=2024-02').end_date).toBe('2024-02-29');
  });

  for (const query of [
    'months=5',
    'months=abc',
    'start=2026-06',
    'end=2026-06',
    'start=2026-08&end=2026-06',
    'start=2026-13&end=2026-12',
    'start=2026-06&end=2027-01',
    'start=2019-01&end=2026-01',
    'start=<script>&end=2026-01',
  ]) {
    it(`falls back to the default and says so for ${query}`, () => {
      expect(resolve(query)).toMatchObject({ preset: 12, startMonth: '2025-12', rejected: true });
    });
  }
});

describe('fire range helpers', () => {
  it('links the default preset without a query', () => {
    expect(fireRangeHref(12)).toBe('/reports/fire');
    expect(fireRangeHref(6)).toBe('/reports/fire?months=6');
  });

  it('keeps the Reports selection the page was opened with', () => {
    const reports = new URLSearchParams('range=yearly&period=2026');
    expect(fireRangeHref(12, reports)).toBe('/reports/fire?range=yearly&period=2026');
    expect(fireRangeHref(6, reports)).toBe('/reports/fire?range=yearly&period=2026&months=6');
  });

  it('labels months the way the other reports do', () => {
    expect(fireRangeLabel('2026-01', '2026-03')).toBe('January 2026 to March 2026');
    expect(fireRangeLabel('2026-01', '2026-03', true)).toBe('Jan 2026 to Mar 2026');
    expect(fireRangeLabel('2026-05', '2026-05')).toBe('May 2026');
  });

  it('offers five years of months, newest first', () => {
    const options = fireRangeMonthOptions('2026-12');

    expect(options).toHaveLength(61);
    expect(options[0]).toEqual({ value: '2026-12', label: 'December 2026' });
    expect(options.at(-1)?.value).toBe('2021-12');
  });

  it('counts the months a range touches', () => {
    expect(fireRangeMonthCount({ startMonth: '2025-12', endMonth: '2026-11' })).toBe(12);
  });
});
