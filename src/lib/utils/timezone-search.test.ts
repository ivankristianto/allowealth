import { describe, expect, test } from 'bun:test';
import {
  buildTimeZoneChoice,
  buildTimeZoneChoices,
  formatUtcOffset,
  matchesTimeZoneQuery,
  normalizeTimeZoneSearch,
} from './timezone-search';

const JANUARY = new Date('2026-01-15T12:00:00Z');
const JULY = new Date('2026-07-15T12:00:00Z');

function matches(zone: string, query: string, now = JANUARY): boolean {
  return matchesTimeZoneQuery(buildTimeZoneChoice(zone, now).search, query);
}

describe('normalizeTimeZoneSearch', () => {
  test('lowercases, strips accents and reads _ and / as spaces', () => {
    expect(normalizeTimeZoneSearch('America/New_York')).toBe('america new york');
    expect(normalizeTimeZoneSearch('  América/Bogotá ')).toBe('america bogota');
  });

  test('splits hyphenated names but keeps the minus of an offset', () => {
    expect(normalizeTimeZoneSearch('America/Port-au-Prince')).toBe('america port au prince');
    expect(normalizeTimeZoneSearch('UTC-05:00')).toBe('utc-05:00');
  });
});

describe('matchesTimeZoneQuery', () => {
  test('matches anywhere in the name, ignoring case', () => {
    expect(matches('Asia/Jakarta', 'jakarta')).toBe(true);
    expect(matches('Asia/Jakarta', 'JAK')).toBe(true);
    expect(matches('America/New_York', 'new york')).toBe(true);
    expect(matches('America/New_York', 'york new')).toBe(true);
    expect(matches('Pacific/Wallis', 'pacific')).toBe(true);
    expect(matches('Asia/Jakarta', 'tokyo')).toBe(false);
  });

  test('ignores accents typed in the query', () => {
    expect(matches('America/Sao_Paulo', 'São Paulo')).toBe(true);
  });

  test('matches common abbreviations and long names', () => {
    expect(matches('Asia/Jakarta', 'wib')).toBe(true);
    expect(matches('Asia/Jakarta', 'western indonesia')).toBe(true);
    expect(matches('UTC', 'gmt')).toBe(true);
    expect(matches('UTC', 'utc')).toBe(true);
    expect(matches('America/Los_Angeles', 'pst')).toBe(true);
  });

  test('matches an offset typed either way', () => {
    expect(matches('Asia/Jakarta', 'utc+07:00')).toBe(true);
    expect(matches('Asia/Jakarta', 'gmt+7')).toBe(true);
    expect(matches('Asia/Kolkata', '+05:30')).toBe(true);
    expect(matches('America/New_York', 'utc-5')).toBe(true);
    expect(matches('Asia/Jakarta', 'utc-7')).toBe(false);
  });

  test('an empty query matches everything', () => {
    expect(matches('Asia/Jakarta', '   ')).toBe(true);
  });
});

describe('formatUtcOffset', () => {
  test('formats positive, negative, half-hour and zero offsets', () => {
    expect(formatUtcOffset('Asia/Jakarta', JANUARY)).toBe('UTC+07:00');
    expect(formatUtcOffset('Asia/Kolkata', JANUARY)).toBe('UTC+05:30');
    expect(formatUtcOffset('America/New_York', JANUARY)).toBe('UTC-05:00');
    expect(formatUtcOffset('UTC', JANUARY)).toBe('UTC+00:00');
  });

  test('follows daylight saving on the given date', () => {
    expect(formatUtcOffset('America/New_York', JULY)).toBe('UTC-04:00');
    expect(formatUtcOffset('Europe/London', JULY)).toBe('UTC+01:00');
    expect(formatUtcOffset('Australia/Sydney', JANUARY)).toBe('UTC+11:00');
  });
});

describe('buildTimeZoneChoice', () => {
  test('labels a zone with spaces and its offset', () => {
    expect(buildTimeZoneChoice('Asia/Jakarta', JANUARY).label).toBe('Asia/Jakarta (UTC+07:00)');
    expect(buildTimeZoneChoice('America/New_York', JULY).label).toBe(
      'America/New York (UTC-04:00)'
    );
  });

  test('builds one choice per zone and recomputes on another day', () => {
    const zones = ['UTC', 'America/New_York'];
    expect(buildTimeZoneChoices(zones, JANUARY).map((choice) => choice.value)).toEqual(zones);
    expect(buildTimeZoneChoices(zones, JULY)[1]?.label).toBe('America/New York (UTC-04:00)');
  });
});
