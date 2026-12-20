/** Search and label helpers for the timezone picker; safe on the server and in the browser. */

export interface TimeZoneChoice {
  value: string;
  label: string;
  /** Normalized text the filter matches against: name, aliases, long name and offset. */
  search: string;
}

// Abbreviations people type that Intl's long names don't contain.
const TIME_ZONE_ALIASES: Record<string, string[]> = {
  UTC: ['GMT', 'Coordinated Universal Time', 'Zulu'],
  'Etc/UTC': ['GMT', 'Coordinated Universal Time'],
  'Europe/London': ['GMT', 'BST', 'UK'],
  'Asia/Jakarta': ['WIB', 'Indonesia'],
  'Asia/Makassar': ['WITA', 'Indonesia', 'Bali'],
  'Asia/Jayapura': ['WIT', 'Indonesia'],
  'Asia/Singapore': ['SGT'],
  'Asia/Kuala_Lumpur': ['MYT', 'Malaysia'],
  'Asia/Bangkok': ['ICT', 'Thailand'],
  'Asia/Manila': ['PHT', 'Philippines'],
  'Asia/Kolkata': ['IST', 'India'],
  'Asia/Calcutta': ['IST', 'India'],
  'Asia/Tokyo': ['JST', 'Japan'],
  'Asia/Seoul': ['KST', 'Korea'],
  'Asia/Shanghai': ['CST', 'China', 'Beijing'],
  'Asia/Hong_Kong': ['HKT'],
  'Asia/Dubai': ['GST', 'UAE'],
  'Australia/Sydney': ['AEST', 'AEDT'],
  'Australia/Melbourne': ['AEST', 'AEDT'],
  'Australia/Perth': ['AWST'],
  'Pacific/Auckland': ['NZST', 'NZDT', 'New Zealand'],
  'Europe/Paris': ['CET', 'CEST'],
  'Europe/Berlin': ['CET', 'CEST'],
  'Europe/Amsterdam': ['CET', 'CEST'],
  'America/New_York': ['EST', 'EDT', 'Eastern'],
  'America/Chicago': ['CST', 'CDT', 'Central'],
  'America/Denver': ['MST', 'MDT', 'Mountain'],
  'America/Los_Angeles': ['PST', 'PDT', 'Pacific Time'],
  'America/Sao_Paulo': ['BRT', 'Brazil'],
};

/** Lowercases, strips accents and treats `_`, `/` and hyphens between letters as spaces. */
export function normalizeTimeZoneSearch(text: string): string {
  return (
    text
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[_/]+/g, ' ')
      // Port-au-Prince reads as words, but the minus in UTC-05:00 must stay
      .replace(/(?<=\p{L})-(?=\p{L})/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/** True when every word of `query` appears somewhere in the choice's search text. */
export function matchesTimeZoneQuery(search: string, query: string): boolean {
  const words = normalizeTimeZoneSearch(query).split(' ').filter(Boolean);
  return words.every((word) => search.includes(word));
}

function zoneNamePart(
  timeZone: string,
  style: 'longOffset' | 'long',
  now: Date
): string | undefined {
  return new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: style })
    .formatToParts(now)
    .find((part) => part.type === 'timeZoneName')?.value;
}

/** Offset of `timeZone` at `now`, as `UTC+07:00`; daylight saving follows the date. */
export function formatUtcOffset(timeZone: string, now: Date = new Date()): string {
  const gmt = zoneNamePart(timeZone, 'longOffset', now) ?? 'GMT';
  const offset = gmt.replace(/^GMT/, '');
  return `UTC${offset === '' ? '+00:00' : offset}`;
}

export function formatTimeZoneName(timeZone: string): string {
  return timeZone.replaceAll('_', ' ');
}

export function buildTimeZoneChoice(timeZone: string, now: Date = new Date()): TimeZoneChoice {
  const offset = formatUtcOffset(timeZone, now);
  const longName = zoneNamePart(timeZone, 'long', now) ?? '';
  // "GMT+7" style, so a search for "gmt+7" or "utc+7" also lands
  const shortOffset = offset.replace(/^UTC/, '').replace(/^([+-])0?(\d+):00$/, '$1$2');
  const aliases = TIME_ZONE_ALIASES[timeZone] ?? [];
  return {
    value: timeZone,
    label: `${formatTimeZoneName(timeZone)} (${offset})`,
    search: normalizeTimeZoneSearch(
      [timeZone, ...aliases, longName, offset, `gmt${shortOffset}`, `utc${shortOffset}`].join(' ')
    ),
  };
}

const choiceCache = new Map<string, TimeZoneChoice[]>();

/** Choices for `zones`, cached per UTC day and zone list so offsets change with daylight saving. */
export function buildTimeZoneChoices(zones: string[], now: Date = new Date()): TimeZoneChoice[] {
  const key = `${now.toISOString().slice(0, 10)}|${zones.length}|${zones[0] ?? ''}`;
  const cached = choiceCache.get(key);
  if (cached) return cached;
  const choices = zones.map((zone) => buildTimeZoneChoice(zone, now));
  choiceCache.clear();
  choiceCache.set(key, choices);
  return choices;
}
