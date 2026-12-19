import { describe, expect, test } from 'bun:test';
import {
  freedAnnualBurn,
  installmentProgress,
  monthlyEquivalent,
  type InstallmentSchedule,
} from './installments';

const SCHEDULE: InstallmentSchedule = {
  start_date: '2025-01-15',
  day_of_month: 15,
  frequency: 'monthly',
  interval_count: 1,
  total_occurrences: 12,
  starting_occurrence_number: 1,
  end_date: null,
};

describe('installmentProgress', () => {
  test('a new installment has everything remaining and ends on its last due date', () => {
    expect(installmentProgress(SCHEDULE, { confirmed: 0, skipped: 0 })).toEqual({
      completed_occurrences: 0,
      remaining_occurrences: 12,
      end_date: '2025-12-15',
    });
  });

  test('confirmed occurrences move from remaining to completed', () => {
    expect(installmentProgress(SCHEDULE, { confirmed: 5, skipped: 0 })).toMatchObject({
      completed_occurrences: 5,
      remaining_occurrences: 7,
    });
  });

  test('occurrences paid before tracking started count as completed', () => {
    // Tracking starts at payment 25 of 36, so the first due date is payment 25
    const midway = { ...SCHEDULE, total_occurrences: 36, starting_occurrence_number: 25 };
    expect(installmentProgress(midway, { confirmed: 2, skipped: 0 })).toEqual({
      completed_occurrences: 26,
      remaining_occurrences: 10,
      end_date: '2025-12-15',
    });
  });

  test('a skipped occurrence lowers what remains without counting as completed', () => {
    expect(installmentProgress(SCHEDULE, { confirmed: 3, skipped: 1 })).toMatchObject({
      completed_occurrences: 3,
      remaining_occurrences: 8,
    });
  });

  test('a finished installment has nothing remaining and never exceeds its total', () => {
    expect(installmentProgress(SCHEDULE, { confirmed: 13, skipped: 0 })).toMatchObject({
      completed_occurrences: 12,
      remaining_occurrences: 0,
    });
  });

  test('clamps the last due date to the end of a short month', () => {
    const monthEnd = {
      ...SCHEDULE,
      start_date: '2025-01-31',
      day_of_month: 31,
      total_occurrences: 2,
    };
    expect(installmentProgress(monthEnd, { confirmed: 0, skipped: 0 }).end_date).toBe('2025-02-28');
  });

  test('uses the template end date when it comes before the last occurrence', () => {
    const cut = { ...SCHEDULE, end_date: '2025-09-30' };
    expect(installmentProgress(cut, { confirmed: 0, skipped: 0 }).end_date).toBe('2025-09-30');
  });

  test('weekly and every-other-month schedules end on the right date', () => {
    const weekly = { ...SCHEDULE, frequency: 'weekly' as const, total_occurrences: 4 };
    expect(installmentProgress(weekly, { confirmed: 0, skipped: 0 }).end_date).toBe('2025-02-05');
    const bimonthly = { ...SCHEDULE, interval_count: 2, total_occurrences: 3 };
    expect(installmentProgress(bimonthly, { confirmed: 0, skipped: 0 }).end_date).toBe(
      '2025-05-15'
    );
  });
});

describe('roll-off projection', () => {
  test('a monthly installment frees 12 payments a year once it ends', () => {
    const monthly = monthlyEquivalent('4500000', 'monthly', 1);
    expect(monthly.toFixed()).toBe('4500000');
    expect(freedAnnualBurn(monthly).toFixed()).toBe('54000000');
  });

  test('a quarterly installment is spread over its interval', () => {
    const monthly = monthlyEquivalent('3000000', 'monthly', 3);
    expect(monthly.toFixed()).toBe('1000000');
    expect(freedAnnualBurn(monthly).toFixed()).toBe('12000000');
  });

  test('a weekly installment frees 52 payments a year', () => {
    const monthly = monthlyEquivalent('100.50', 'weekly', 1);
    expect(freedAnnualBurn(monthly).toFixed()).toBe('5226');
  });
});
