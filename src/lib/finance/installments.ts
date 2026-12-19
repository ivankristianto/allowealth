import type Decimal from 'decimal.js';
import { calculateDueDate } from '@/lib/utils/recurring-dates';
import { toDecimal, type DecimalInput } from './money';

export interface InstallmentSchedule {
  start_date: string;
  day_of_month: number;
  frequency: 'weekly' | 'monthly';
  interval_count: number;
  total_occurrences: number;
  starting_occurrence_number: number;
  end_date: string | null;
}

export interface InstallmentProgress {
  completed_occurrences: number;
  skipped_occurrences: number;
  remaining_occurrences: number;
  /** Due date of the last scheduled occurrence. */
  end_date: string;
}

/**
 * Progress by date: an occurrence due on or before `today` has elapsed whether or not anyone
 * confirmed it, so backfilled history counts down. Payments confirmed ahead of schedule count
 * too. Completed, skipped and remaining add up to the occurrences the schedule holds.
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

  // A template end date before the last due date cuts the schedule short
  let scheduled = total - paidBeforeTracking;
  while (scheduled > 0 && schedule.end_date && dueDate(scheduled - 1) > schedule.end_date) {
    scheduled -= 1;
  }
  let elapsed = 0;
  while (elapsed < scheduled && dueDate(elapsed) <= today) elapsed += 1;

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
