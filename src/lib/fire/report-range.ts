/** The FIRE report's date range: whole months, picked by preset or by a start and end month. */
import {
  addMonths,
  firstDayOfMonth,
  isMonthKey,
  lastDayOfMonth,
  monthRange,
  monthsBetween,
} from '@/lib/finance/months';
import { hrefWithQuery } from '@/lib/navigation/way-back';
import { formatPeriodLabel, shortPeriodLabel } from '@/lib/utils/date';

export const FIRE_RANGE_PRESETS = [3, 6, 12, 24] as const;
export type FireRangePreset = (typeof FIRE_RANGE_PRESETS)[number];
export const DEFAULT_FIRE_RANGE_PRESET: FireRangePreset = 12;
/** How far back the custom range pickers reach. */
export const FIRE_RANGE_HISTORY_MONTHS = 60;
export const FIRE_REPORT_PATH = '/reports/fire';

export interface FireRange {
  /** The preset in effect, null for a custom range. */
  preset: FireRangePreset | null;
  startMonth: string;
  endMonth: string;
  start_date: string;
  end_date: string;
  /** "December 2025 to November 2026" */
  label: string;
  /** True when the URL asked for a range that could not be used, so the default is shown. */
  rejected: boolean;
}

function presetRange(months: FireRangePreset, currentMonth: string) {
  const endMonth = addMonths(currentMonth, -1);
  return { startMonth: addMonths(endMonth, 1 - months), endMonth };
}

export function fireRangeLabel(startMonth: string, endMonth: string, short = false): string {
  const format = (month: string) =>
    short ? shortPeriodLabel(formatPeriodLabel(month)) : formatPeriodLabel(month);
  return startMonth === endMonth
    ? format(startMonth)
    : `${format(startMonth)} to ${format(endMonth)}`;
}

/**
 * Reads `?months=6` or `?start=2026-01&end=2026-06`. A preset ends with the last full month,
 * because averages divide by the months a range touches and a part month would dilute them.
 */
export function resolveFireRange(params: URLSearchParams, currentMonth: string): FireRange {
  const start = params.get('start');
  const end = params.get('end');
  const months = params.get('months');
  const earliest = addMonths(currentMonth, -FIRE_RANGE_HISTORY_MONTHS);

  let preset: FireRangePreset | null = DEFAULT_FIRE_RANGE_PRESET;
  let range = presetRange(DEFAULT_FIRE_RANGE_PRESET, currentMonth);
  let rejected = false;

  if (start !== null || end !== null) {
    const usable =
      start !== null &&
      end !== null &&
      isMonthKey(start) &&
      isMonthKey(end) &&
      start <= end &&
      end <= currentMonth &&
      start >= earliest;
    if (usable) {
      preset = null;
      range = { startMonth: start, endMonth: end };
    } else {
      rejected = true;
    }
  } else if (months !== null) {
    const asked = FIRE_RANGE_PRESETS.find((candidate) => String(candidate) === months);
    if (asked) {
      preset = asked;
      range = presetRange(asked, currentMonth);
    } else {
      rejected = true;
    }
  }

  return {
    preset,
    ...range,
    start_date: firstDayOfMonth(range.startMonth),
    end_date: lastDayOfMonth(range.endMonth),
    label: fireRangeLabel(range.startMonth, range.endMonth),
    rejected,
  };
}

export function fireRangeHref(
  preset: FireRangePreset,
  reportsQuery = new URLSearchParams()
): string {
  const query = new URLSearchParams(reportsQuery);
  if (preset !== DEFAULT_FIRE_RANGE_PRESET) query.set('months', String(preset));
  return hrefWithQuery(FIRE_REPORT_PATH, query);
}

/** Months the custom pickers offer, newest first. */
export function fireRangeMonthOptions(
  currentMonth: string
): Array<{ value: string; label: string }> {
  return monthRange(addMonths(currentMonth, -FIRE_RANGE_HISTORY_MONTHS), currentMonth)
    .reverse()
    .map((value) => ({ value, label: formatPeriodLabel(value) }));
}

export function fireRangeMonthCount(range: Pick<FireRange, 'startMonth' | 'endMonth'>): number {
  return monthsBetween(range.startMonth, range.endMonth) + 1;
}
