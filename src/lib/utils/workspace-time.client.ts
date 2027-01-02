import {
  getCurrentDateISO,
  getCurrentMonthISO,
  getRuntimeTimeZone,
  getStartOfDayInTimeZone,
  normalizeTimeZone,
} from './date';

/** The workspace zone from `<body data-workspace-timezone>`, else the browser's zone. */
export function getWorkspaceTimeZone(): string {
  const fromBody =
    typeof document === 'undefined' ? undefined : document.body?.dataset.workspaceTimezone;
  return normalizeTimeZone(fromBody) ?? getRuntimeTimeZone();
}

/** Today (YYYY-MM-DD) in the workspace zone. */
export function getWorkspaceToday(now: Date = new Date()): string {
  return getCurrentDateISO(getWorkspaceTimeZone(), now);
}

const HALF_DAY_MS = 12 * 60 * 60 * 1000;

export function getWorkspaceMidday(dayIso: string): Date {
  const midnight = getStartOfDayInTimeZone(dayIso, getWorkspaceTimeZone());
  return new Date(midnight.getTime() + HALF_DAY_MS);
}

/** The current month (YYYY-MM) in the workspace zone. */
export function getWorkspaceMonth(now: Date = new Date()): string {
  return getCurrentMonthISO(getWorkspaceTimeZone(), now);
}
