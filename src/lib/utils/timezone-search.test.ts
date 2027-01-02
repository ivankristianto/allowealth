import { describe, expect, test } from 'bun:test';
import {
  NO_MATCH,
  buildTimeZoneChoice,
  buildTimeZoneChoices,
  formatUtcOffset,
  isSameTimeZone,
  modernTimeZoneName,
  normalizeTimeZoneSearch,
  rankTimeZoneChoices,
  rankTimeZoneMatch,
  withSavedTimeZone,
} from './timezone-search';

const JANUARY = new Date('2027-01-15T12:00:00Z');
const JULY = new Date('2027-07-15T12:00:00Z');
// New York moves from UTC-05:00 to UTC-04:00 at 07:00 UTC on 14 March 2027
const NY_BEFORE_DST = new Date('2027-03-14T06:30:00Z');
const NY_AFTER_DST = new Date('2027-03-14T07:30:00Z');

// Runtimes differ: macOS Bun and Chromium list old spellings of renamed zones, Linux Bun (CI)
// lists current ones. Fixed lists keep the tests independent of the machine.
const LEGACY_LIST = [
  'Africa/Abidjan',
  'Africa/Bangui',
  'America/Godthab',
  'America/Indiana/Knox',
  'America/New_York',
  'Antarctica/Vostok',
  'Asia/Calcutta',
  'Asia/Katmandu',
  'Asia/Rangoon',
  'Asia/Saigon',
  'Asia/Tokyo',
  'Asia/Ust-Nera',
  'Europe/Kiev',
  'Europe/London',
  'UTC',
];
const MODERN_LIST = LEGACY_LIST.map(modernTimeZoneName);

function matches(zone: string, query: string, now = JANUARY): boolean {
  return rankTimeZoneMatch(buildTimeZoneChoice(zone, now), query) !== NO_MATCH;
}

function topValues(query: string, count = 3, zones = LEGACY_LIST): string[] {
  return rankTimeZoneChoices(buildTimeZoneChoices(zones, JANUARY), query)
    .slice(0, count)
    .map((choice) => choice.value);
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

describe('matching', () => {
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
    expect(matches('America/Los_Angeles', 'pst')).toBe(true);
  });

  test('matches an offset typed either way', () => {
    expect(matches('Asia/Jakarta', 'utc+07:00')).toBe(true);
    expect(matches('Asia/Jakarta', 'gmt+7')).toBe(true);
    expect(matches('Asia/Calcutta', '+05:30')).toBe(true);
    expect(matches('America/New_York', 'utc-5')).toBe(true);
    expect(matches('Asia/Jakarta', 'utc-7')).toBe(false);
  });

  test('leaves Etc/GMT names out of offset searches, whose sign reads backwards', () => {
    expect(matches('Etc/GMT+7', 'utc-07:00')).toBe(false);
    expect(matches('Etc/GMT+7', 'gmt-7')).toBe(false);
  });
});

describe('ranking', () => {
  test('an exact name or alias comes first, so "utc" then Enter picks UTC', () => {
    expect(topValues('utc', 1)).toEqual(['UTC']);
    expect(topValues('gmt', 2)).toEqual(['Europe/London', 'UTC']);
    expect(topValues('est', 1)).toEqual(['America/New_York']);
    expect(topValues('eastern', 1)).toEqual(['America/New_York']);
    expect(topValues('india', 1)).toEqual(['Asia/Calcutta']);
  });

  test('a city that starts with the query beats a match inside a word', () => {
    expect(topValues('tok', 1)).toEqual(['Asia/Tokyo']);
    const ranked = topValues('tok', LEGACY_LIST.length);
    expect(ranked.indexOf('Asia/Tokyo')).toBeLessThan(ranked.indexOf('Antarctica/Vostok'));
  });

  test('a word start inside a longer name ranks before a match anywhere', () => {
    const tokyo = buildTimeZoneChoice('Asia/Tokyo', JANUARY);
    const vostok = buildTimeZoneChoice('Antarctica/Vostok', JANUARY);
    expect(rankTimeZoneMatch(tokyo, 'tokyo')).toBe(0);
    expect(rankTimeZoneMatch(tokyo, 'tok')).toBe(1);
    expect(rankTimeZoneMatch(vostok, 'tok')).toBe(2);
  });

  test('ties keep the list order', () => {
    expect(topValues('pacific/', 2, ['Pacific/Wallis', 'Pacific/Apia'])).toEqual([
      'Pacific/Wallis',
      'Pacific/Apia',
    ]);
  });
});

describe('renamed zones', () => {
  test('searching the current name finds the listed zone first', () => {
    expect(topValues('kolkata', 1)).toEqual(['Asia/Calcutta']);
    expect(topValues('kathmandu', 1)).toEqual(['Asia/Katmandu']);
    expect(topValues('kyiv', 1)).toEqual(['Europe/Kiev']);
    expect(topValues('ho chi minh', 1)).toEqual(['Asia/Saigon']);
    expect(topValues('yangon', 1)).toEqual(['Asia/Rangoon']);
    expect(topValues('nuuk', 1)).toEqual(['America/Godthab']);
  });

  test('the old name still finds it too', () => {
    expect(topValues('calcutta', 1)).toEqual(['Asia/Calcutta']);
    expect(topValues('kiev', 1)).toEqual(['Europe/Kiev']);
  });

  test('a runtime that lists current names finds both spellings', () => {
    expect(topValues('kolkata', 1, MODERN_LIST)).toEqual(['Asia/Kolkata']);
    expect(topValues('calcutta', 1, MODERN_LIST)).toEqual(['Asia/Kolkata']);
    expect(topValues('saigon', 1, MODERN_LIST)).toEqual(['Asia/Ho_Chi_Minh']);
    expect(withSavedTimeZone(MODERN_LIST, 'Asia/Calcutta')).toContain('Asia/Calcutta');
    expect(withSavedTimeZone(MODERN_LIST, 'Asia/Calcutta')).not.toContain('Asia/Kolkata');
  });

  test('labels show the current name but keep the listed ID as the value', () => {
    const choice = buildTimeZoneChoice('Asia/Calcutta', JANUARY);
    expect(choice.value).toBe('Asia/Calcutta');
    expect(choice.label).toBe('Asia/Kolkata (UTC+05:30)');
    expect(buildTimeZoneChoice('Europe/Kiev', JANUARY).label).toBe('Europe/Kyiv (UTC+02:00)');
  });

  test('both spellings count as the same zone', () => {
    expect(modernTimeZoneName('Asia/Katmandu')).toBe('Asia/Kathmandu');
    expect(isSameTimeZone('Asia/Kolkata', 'Asia/Calcutta')).toBe(true);
    expect(isSameTimeZone('Asia/Calcutta', 'Asia/Kolkata')).toBe(true);
    expect(isSameTimeZone('Asia/Kolkata', 'Asia/Jakarta')).toBe(false);
  });

  test('a saved value keeps its own spelling in the list, without a duplicate', () => {
    expect(withSavedTimeZone(['Asia/Calcutta', 'UTC'], 'Asia/Kolkata')).toEqual([
      'Asia/Kolkata',
      'UTC',
    ]);
    expect(withSavedTimeZone(['Asia/Calcutta', 'UTC'], 'Asia/Calcutta')).toEqual([
      'Asia/Calcutta',
      'UTC',
    ]);
    expect(withSavedTimeZone(['UTC'], 'Asia/Kathmandu')).toEqual(['Asia/Kathmandu', 'UTC']);
  });
});

describe('formatUtcOffset', () => {
  test('formats positive, negative, half-hour and zero offsets', () => {
    expect(formatUtcOffset('Asia/Jakarta', JANUARY)).toBe('UTC+07:00');
    expect(formatUtcOffset('Asia/Calcutta', JANUARY)).toBe('UTC+05:30');
    expect(formatUtcOffset('America/New_York', JANUARY)).toBe('UTC-05:00');
    expect(formatUtcOffset('UTC', JANUARY)).toBe('UTC+00:00');
  });

  test('follows daylight saving on the given date', () => {
    expect(formatUtcOffset('America/New_York', JULY)).toBe('UTC-04:00');
    expect(formatUtcOffset('Europe/London', JULY)).toBe('UTC+01:00');
    expect(formatUtcOffset('Australia/Sydney', JANUARY)).toBe('UTC+11:00');
  });

  test('changes within the day of a daylight saving change', () => {
    expect(formatUtcOffset('America/New_York', NY_BEFORE_DST)).toBe('UTC-05:00');
    expect(formatUtcOffset('America/New_York', NY_AFTER_DST)).toBe('UTC-04:00');
  });
});

describe('buildTimeZoneChoices', () => {
  test('labels a zone with spaces and its offset', () => {
    expect(buildTimeZoneChoice('Asia/Jakarta', JANUARY).label).toBe('Asia/Jakarta (UTC+07:00)');
    expect(buildTimeZoneChoice('America/New_York', JULY).label).toBe(
      'America/New York (UTC-04:00)'
    );
  });

  test('builds labels for the instant given, with nothing cached across calls', () => {
    const zones = ['UTC', 'America/New_York'];
    const early = buildTimeZoneChoices(zones, NY_BEFORE_DST);
    const later = buildTimeZoneChoices(zones, NY_AFTER_DST);
    expect(early.map((choice) => choice.value)).toEqual(zones);
    expect(early[1]?.label).toBe('America/New York (UTC-05:00)');
    expect(later[1]?.label).toBe('America/New York (UTC-04:00)');
    expect(rankTimeZoneChoices(later, 'utc-4').map((choice) => choice.value)).toEqual([
      'America/New_York',
    ]);
  });
});
