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

// Payments fall on the 15th of each month of 2025
const BEFORE_FIRST = '2025-01-01';

describe('installmentProgress', () => {
  test('a new installment has everything remaining and ends on its last due date', () => {
    expect(installmentProgress(SCHEDULE, { confirmed: 0, skipped: 0 }, BEFORE_FIRST)).toEqual({
      completed_occurrences: 0,
      skipped_occurrences: 0,
      remaining_occurrences: 12,
      end_date: '2025-12-15',
    });
  });

  test('confirmed occurrences move from remaining to completed', () => {
    expect(installmentProgress(SCHEDULE, { confirmed: 5, skipped: 0 }, '2025-05-20')).toEqual({
      completed_occurrences: 5,
      skipped_occurrences: 0,
      remaining_occurrences: 7,
      end_date: '2025-12-15',
    });
  });

  test('unconfirmed occurrences count once their due date has passed', () => {
    // Backfilled history: five due dates gone by, none confirmed
    expect(installmentProgress(SCHEDULE, { confirmed: 0, skipped: 0 }, '2025-05-15')).toMatchObject(
      { completed_occurrences: 5, remaining_occurrences: 7 }
    );
    // The day before the fifth is due
    expect(installmentProgress(SCHEDULE, { confirmed: 0, skipped: 0 }, '2025-05-14')).toMatchObject(
      { completed_occurrences: 4, remaining_occurrences: 8 }
    );
  });

  test('a schedule that has run out has nothing remaining, confirmed or not', () => {
    for (const confirmed of [0, 2, 12]) {
      expect(installmentProgress(SCHEDULE, { confirmed, skipped: 0 }, '2026-06-01')).toMatchObject({
        completed_occurrences: 12,
        remaining_occurrences: 0,
        end_date: '2025-12-15',
      });
    }
  });

  test('a skipped occurrence uses its slot without counting as paid', () => {
    expect(installmentProgress(SCHEDULE, { confirmed: 3, skipped: 1 }, '2025-04-20')).toEqual({
      completed_occurrences: 3,
      skipped_occurrences: 1,
      remaining_occurrences: 8,
      end_date: '2025-12-15',
    });
  });

  test('confirmed, skipped and unconfirmed together still add up to the total', () => {
    // Six due dates passed: 2 confirmed, 1 skipped, 3 never confirmed
    const mixed = installmentProgress(SCHEDULE, { confirmed: 2, skipped: 1 }, '2025-06-30');
    expect(mixed).toMatchObject({
      completed_occurrences: 5,
      skipped_occurrences: 1,
      remaining_occurrences: 6,
    });
    expect(
      mixed.completed_occurrences + mixed.skipped_occurrences + mixed.remaining_occurrences
    ).toBe(SCHEDULE.total_occurrences);

    // One skipped out of 24, the first due date just passed: 0 paid, 1 skipped, 23 to go
    const long = { ...SCHEDULE, total_occurrences: 24 };
    expect(installmentProgress(long, { confirmed: 0, skipped: 1 }, '2025-01-20')).toMatchObject({
      completed_occurrences: 0,
      skipped_occurrences: 1,
      remaining_occurrences: 23,
    });
  });

  test('payments confirmed ahead of schedule count before their due date', () => {
    expect(installmentProgress(SCHEDULE, { confirmed: 4, skipped: 0 }, '2025-02-01')).toMatchObject(
      { completed_occurrences: 4, remaining_occurrences: 8 }
    );
  });

  test('occurrences paid before tracking started count as completed', () => {
    // Tracking starts at payment 25 of 36, so the first due date is payment 25
    const midway = { ...SCHEDULE, total_occurrences: 36, starting_occurrence_number: 25 };
    expect(installmentProgress(midway, { confirmed: 2, skipped: 0 }, '2025-02-20')).toEqual({
      completed_occurrences: 26,
      skipped_occurrences: 0,
      remaining_occurrences: 10,
      end_date: '2025-12-15',
    });
  });

  test('never exceeds its total', () => {
    expect(
      installmentProgress(SCHEDULE, { confirmed: 13, skipped: 0 }, BEFORE_FIRST)
    ).toMatchObject({ completed_occurrences: 12, remaining_occurrences: 0 });
  });

  test('clamps the last due date to the end of a short month', () => {
    const monthEnd = {
      ...SCHEDULE,
      start_date: '2025-01-31',
      day_of_month: 31,
      total_occurrences: 2,
    };
    expect(installmentProgress(monthEnd, { confirmed: 0, skipped: 0 }, BEFORE_FIRST).end_date).toBe(
      '2025-02-28'
    );
  });

  test('a template end date before the last occurrence cuts the schedule short', () => {
    const cut = { ...SCHEDULE, end_date: '2025-09-30' };
    expect(installmentProgress(cut, { confirmed: 0, skipped: 0 }, '2025-03-20')).toEqual({
      completed_occurrences: 3,
      skipped_occurrences: 0,
      remaining_occurrences: 6,
      end_date: '2025-09-15',
    });
  });

  test('weekly and every-other-month schedules end on the right date', () => {
    const none = { confirmed: 0, skipped: 0 };
    const weekly = { ...SCHEDULE, frequency: 'weekly' as const, total_occurrences: 4 };
    expect(installmentProgress(weekly, none, BEFORE_FIRST).end_date).toBe('2025-02-05');
    const bimonthly = { ...SCHEDULE, interval_count: 2, total_occurrences: 3 };
    expect(installmentProgress(bimonthly, none, BEFORE_FIRST).end_date).toBe('2025-05-15');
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

describe('installmentProgress on a very long schedule', () => {
  test('counts due dates without walking every occurrence', () => {
    const long = { ...SCHEDULE, total_occurrences: 5_000_000, end_date: '2025-06-30' };
    const started = performance.now();
    const progress = installmentProgress(long, { confirmed: 0, skipped: 0 }, '2025-03-20');

    expect(progress).toEqual({
      completed_occurrences: 3,
      skipped_occurrences: 0,
      remaining_occurrences: 3,
      end_date: '2025-06-15',
    });
    expect(performance.now() - started).toBeLessThan(50);
  });
});

describe('installmentProgress with a stored count no real schedule has', () => {
  const none = { confirmed: 0, skipped: 0 };
  const isoDay = /^\d{4}-\d{2}-\d{2}$/;

  for (const total of [200_000, 5_000_000, 2_147_483_648, 2 ** 40]) {
    test(`${total} occurrences still end on a four-digit-year date`, () => {
      const progress = installmentProgress(
        { ...SCHEDULE, total_occurrences: total },
        none,
        '2025-03-20'
      );

      expect(progress.end_date).toMatch(isoDay);
      expect(progress.end_date.slice(0, 4)).toBe('9999');
      expect(progress.completed_occurrences).toBe(3);
      // January 2025 to December 9999, monthly, less the three that have passed
      expect(progress.remaining_occurrences).toBe((9999 - 2025 + 1) * 12 - 3);
    });
  }

  test('a count past 32 bits with an end date keeps the installment listed', () => {
    const progress = installmentProgress(
      { ...SCHEDULE, total_occurrences: 2_147_483_648, end_date: '2025-06-30' },
      none,
      '2025-03-20'
    );

    expect(progress).toEqual({
      completed_occurrences: 3,
      skipped_occurrences: 0,
      remaining_occurrences: 3,
      end_date: '2025-06-15',
    });
  });
});
