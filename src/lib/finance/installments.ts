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
  remaining_occurrences: number;
  /** Due date of the last occurrence, or the template's own end date when that is earlier. */
  end_date: string;
}

/**
 * Progress of an installment, derived from its occurrences. Occurrences before
 * `starting_occurrence_number` were paid before tracking began and count as completed.
 * A skipped occurrence uses up its number without being paid, so it lowers what remains
 * without raising what is completed.
 */
export function installmentProgress(
  schedule: InstallmentSchedule,
  counts: { confirmed: number; skipped: number }
): InstallmentProgress {
  const total = schedule.total_occurrences;
  const paidBeforeTracking = Math.max(schedule.starting_occurrence_number - 1, 0);
  const completed = Math.min(paidBeforeTracking + counts.confirmed, total);
  const remaining = Math.max(total - paidBeforeTracking - counts.confirmed - counts.skipped, 0);

  const lastDueDate = calculateDueDate(
    schedule.start_date,
    schedule.day_of_month,
    Math.max(total - schedule.starting_occurrence_number, 0),
    schedule.frequency,
    schedule.interval_count
  );
  const endDate =
    schedule.end_date && schedule.end_date < lastDueDate ? schedule.end_date : lastDueDate;

  return { completed_occurrences: completed, remaining_occurrences: remaining, end_date: endDate };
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
