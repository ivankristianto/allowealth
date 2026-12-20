/** Search, ranking and label helpers for the timezone picker; safe on the server and in the browser. */

export interface TimeZoneChoice {
  /** The ID that is submitted and stored */
  value: string;
  /** Current IANA spelling and offset, e.g. "Asia/Kolkata (UTC+05:30)" */
  label: string;
  /** Normalized names that rank higher: both spellings, the city, aliases */
  names: string[];
  /** Normalized text the filter matches against, names plus long name and offsets */
  search: string;
}

// Runtimes (Bun, Chromium) list the old IANA spelling of renamed zones; people type the current one.
const MODERN_ZONE_NAMES: Record<string, string> = {
  'Africa/Asmera': 'Africa/Asmara',
  'America/Buenos_Aires': 'America/Argentina/Buenos_Aires',
  'America/Catamarca': 'America/Argentina/Catamarca',
  'America/Coral_Harbour': 'America/Atikokan',
  'America/Cordoba': 'America/Argentina/Cordoba',
  'America/Godthab': 'America/Nuuk',
  'America/Indianapolis': 'America/Indiana/Indianapolis',
  'America/Jujuy': 'America/Argentina/Jujuy',
  'America/Louisville': 'America/Kentucky/Louisville',
  'America/Mendoza': 'America/Argentina/Mendoza',
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Dacca': 'Asia/Dhaka',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Rangoon': 'Asia/Yangon',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Asia/Thimbu': 'Asia/Thimphu',
  'Asia/Ujung_Pandang': 'Asia/Makassar',
  'Asia/Ulan_Bator': 'Asia/Ulaanbaatar',
  'Atlantic/Faeroe': 'Atlantic/Faroe',
  'Europe/Kiev': 'Europe/Kyiv',
  'Pacific/Enderbury': 'Pacific/Kanton',
  'Pacific/Ponape': 'Pacific/Pohnpei',
  'Pacific/Truk': 'Pacific/Chuuk',
};

const LEGACY_ZONE_NAMES: Record<string, string> = Object.fromEntries(
  Object.entries(MODERN_ZONE_NAMES).map(([legacy, modern]) => [modern, legacy])
);

// Abbreviations people type that Intl's long names don't contain. Keyed by current spelling.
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

/** Current IANA spelling of `timeZone` (Asia/Calcutta becomes Asia/Kolkata). */
export function modernTimeZoneName(timeZone: string): string {
  return MODERN_ZONE_NAMES[timeZone] ?? timeZone;
}

/** True when both IDs name the same zone, under either spelling. */
export function isSameTimeZone(a: string, b: string): boolean {
  return a === b || modernTimeZoneName(a) === modernTimeZoneName(b);
}

/** The runtime list with `saved` in it: as is, swapped for its other spelling, or prepended. */
export function withSavedTimeZone(zones: string[], saved: string): string[] {
  if (zones.includes(saved)) return zones;
  const other = MODERN_ZONE_NAMES[saved] ?? LEGACY_ZONE_NAMES[saved];
  const index = other ? zones.indexOf(other) : -1;
  if (index === -1) return [saved, ...zones];
  return zones.map((zone, position) => (position === index ? saved : zone));
}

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

const formatters = new Map<string, { offset: Intl.DateTimeFormat; long: Intl.DateTimeFormat }>();

// Creating a formatter is the slow part; formatting a date with one is cheap, so offsets stay live.
function zoneFormatters(timeZone: string) {
  let pair = formatters.get(timeZone);
  if (!pair) {
    pair = {
      offset: new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' }),
      long: new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'long' }),
    };
    formatters.set(timeZone, pair);
  }
  return pair;
}

function zoneNamePart(formatter: Intl.DateTimeFormat, now: Date): string | undefined {
  return formatter.formatToParts(now).find((part) => part.type === 'timeZoneName')?.value;
}

/** Offset of `timeZone` at `now`, as `UTC+07:00`; daylight saving follows the instant. */
export function formatUtcOffset(timeZone: string, now: Date = new Date()): string {
  const gmt = zoneNamePart(zoneFormatters(timeZone).offset, now) ?? 'GMT';
  const offset = gmt.replace(/^GMT/, '');
  return `UTC${offset === '' ? '+00:00' : offset}`;
}

export function formatTimeZoneName(timeZone: string): string {
  return modernTimeZoneName(timeZone).replaceAll('_', ' ');
}

export function buildTimeZoneChoice(timeZone: string, now: Date = new Date()): TimeZoneChoice {
  const modern = modernTimeZoneName(timeZone);
  const offset = formatUtcOffset(timeZone, now);
  const longName = zoneNamePart(zoneFormatters(timeZone).long, now) ?? '';
  const names = [
    ...new Set(
      [
        timeZone,
        modern,
        // A runtime that lists the current name should still find the old one
        LEGACY_ZONE_NAMES[modern] ?? '',
        modern.split('/').pop() ?? '',
        ...(TIME_ZONE_ALIASES[modern] ?? []),
      ]
        .filter(Boolean)
        .map(normalizeTimeZoneSearch)
    ),
  ];
  // Etc/GMT+7 is UTC-07:00 (POSIX sign), so its offset words would match the opposite search
  const offsetWords = timeZone.startsWith('Etc/')
    ? []
    : (() => {
        const short = offset.replace(/^UTC/, '').replace(/^([+-])0?(\d+):00$/, '$1$2');
        return [offset, `gmt${short}`, `utc${short}`];
      })();
  return {
    value: timeZone,
    label: `${formatTimeZoneName(timeZone)} (${offset})`,
    names,
    search: normalizeTimeZoneSearch([...names, longName, ...offsetWords].join(' ')),
  };
}

export function buildTimeZoneChoices(zones: string[], now: Date = new Date()): TimeZoneChoice[] {
  return zones.map((zone) => buildTimeZoneChoice(zone, now));
}

export const NO_MATCH = -1;

/**
 * How well `choice` matches `query`; lower is better, NO_MATCH when a word is missing.
 * 0 exact name or alias, 1 a name or word starts with the query, 2 anywhere.
 */
export function rankTimeZoneMatch(choice: TimeZoneChoice, query: string): number {
  return rankNormalized(choice, normalizeTimeZoneSearch(query));
}

function rankNormalized(choice: TimeZoneChoice, normalized: string): number {
  if (normalized === '') return 2;
  const words = normalized.split(' ');
  if (!words.every((word) => choice.search.includes(word))) return NO_MATCH;
  if (choice.names.includes(normalized)) return 0;
  if (choice.names.some((name) => ` ${name}`.includes(` ${normalized}`))) return 1;
  return 2;
}

/** Matching choices, best rank first; ties keep the list's order. */
export function rankTimeZoneChoices(choices: TimeZoneChoice[], query: string): TimeZoneChoice[] {
  const normalized = normalizeTimeZoneSearch(query);
  return choices
    .map((choice, index) => ({ choice, index, rank: rankNormalized(choice, normalized) }))
    .filter(({ rank }) => rank !== NO_MATCH)
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({ choice }) => choice);
}
