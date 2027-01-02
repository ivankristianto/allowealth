import type Decimal from 'decimal.js';
import { calculateDueDate } from '@/lib/utils/recurring-dates';
import type { Currency } from '@/lib/constants/currency';
import { moneyString, sumDecimals, toDecimal, type DecimalInput } from './money';

export interface InstallmentSchedule {
  start_date: string;
  day_of_month: number;
  frequency: 'weekly' | 'monthly';
  interval_count: number;
  total_occurrences: number;
  starting_occurrence_number: number;
  end_date: string | null;
}

const LAST_ISO_DAY = '9999-12-31';

export interface InstallmentProgress {
  completed_occurrences: number;
  skipped_occurrences: number;
  remaining_occurrences: number;
  /** Due date of the last scheduled occurrence. */
  end_date: string;
}

/**
 * Progress by date: an occurrence due on or before `today` has elapsed, confirmed or not,
 * so backfilled history counts down. Completed, skipped and remaining add up to the schedule.
 */
export function installmentProgress(
  schedule: InstallmentSchedule,
  counts: { confirmed: number; skipped: number },
  today: string
): InstallmentProgress {
  const total = schedule.total_occurrences;
  const paidBeforeTracking = Math.min(Math.max(schedule.starting_occurrence_number - 1, 0), total);
  const dueDate = (offset: number) =>
    calculateDueDate(
      schedule.start_date,
      schedule.day_of_month,
      offset,
      schedule.frequency,
      schedule.interval_count
    );

  // Due dates rise with the offset, so a binary search counts them without walking the schedule
  const dueOnOrBefore = (limit: string, count: number): number => {
    let low = 0;
    let high = count;
    while (low < high) {
      // No bit shift: a stored count can be past 32 bits
      const middle = Math.floor((low + high) / 2);
      const due = dueDate(middle);
      // A year past 9999 has more digits and would sort before the limit as text
      if (due.length === limit.length && due <= limit) low = middle + 1;
      else high = middle;
    }
    return low;
  };

  const tracked = total - paidBeforeTracking;
  // A template end date before the last due date cuts the schedule short. So does year 9999:
  // an absurd stored count must not yield a date that is not YYYY-MM-DD.
  const lastDay =
    schedule.end_date && schedule.end_date < LAST_ISO_DAY ? schedule.end_date : LAST_ISO_DAY;
  const scheduled = dueOnOrBefore(lastDay, tracked);
  const elapsed = dueOnOrBefore(today, scheduled);

  const skipped = Math.min(counts.skipped, scheduled);
  const used = Math.min(Math.max(elapsed, counts.confirmed + skipped), scheduled);

  return {
    completed_occurrences: paidBeforeTracking + used - skipped,
    skipped_occurrences: skipped,
    remaining_occurrences: scheduled - used,
    end_date: dueDate(Math.max(scheduled - 1, 0)),
  };
}

/** What one month of a recurring amount costs: weekly amounts are spread over 52 weeks a year. */
export function monthlyEquivalent(
  amount: DecimalInput,
  frequency: 'weekly' | 'monthly',
  intervalCount: number
): Decimal {
  const interval = Math.max(intervalCount, 1);
  const perOccurrence = toDecimal(amount);
  return frequency === 'weekly'
    ? perOccurrence.times(52).dividedBy(12 * interval)
    : perOccurrence.dividedBy(interval);
}

/** Burn freed each year once an installment with this monthly cost is paid off. */
export function freedAnnualBurn(monthlyAmount: DecimalInput): Decimal {
  return toDecimal(monthlyAmount).times(12);
}

interface RolloffAmounts {
  counts_toward_burn: boolean;
  monthly_amount: string | null;
  freed_annual_burn: string | null;
}

/** Sums the rounded rows on each side of net burn, so the totals add up to what the list shows. */
export function installmentTotals(rolloffs: readonly RolloffAmounts[], currency: Currency) {
  const sum = (rows: RolloffAmounts[], pick: (row: RolloffAmounts) => string | null) =>
    moneyString(sumDecimals(rows.flatMap((row) => pick(row) ?? [])), currency);
  const inBurn = rolloffs.filter((rolloff) => rolloff.counts_toward_burn);
  const outside = rolloffs.filter((rolloff) => !rolloff.counts_toward_burn);
  const unconverted = (rows: RolloffAmounts[]) =>
    rows.filter((row) => row.monthly_amount === null).length;
  return {
    in_burn: {
      count: inBurn.length,
      monthly_amount: sum(inBurn, (row) => row.monthly_amount),
      freed_annual_burn: sum(inBurn, (row) => row.freed_annual_burn),
      unconverted: unconverted(inBurn),
    },
    outside_burn: {
      count: outside.length,
      monthly_amount: sum(outside, (row) => row.monthly_amount),
      unconverted: unconverted(outside),
    },
  };
}
