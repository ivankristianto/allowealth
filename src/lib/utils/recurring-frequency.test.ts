import { describe, expect, test } from 'bun:test';
import { formatRecurringRhythm, rhythmAfterAmount } from './recurring-frequency';

const MONDAY = '2031-01-06';
const rhythm = (frequency: 'weekly' | 'monthly', intervalCount: number, dayOfMonth = 28) => ({
  frequency,
  intervalCount,
  dayOfMonth,
  paymentDate: MONDAY,
});

const RHYTHMS = [
  ['monthly', 1, 'Every 28th', 'on the 28th, every month'],
  ['monthly', 28, 'On the 28th, every 28 months', 'on the 28th, every 28 months'],
  ['monthly', 12, 'On the 28th, every year', 'on the 28th, every year'],
  ['weekly', 1, 'Every Monday', 'on Monday, every week'],
  ['weekly', 2, 'On Monday, every 2 weeks', 'on Monday, every 2 weeks'],
] as const;

describe('recurring rhythm words', () => {
  for (const [frequency, interval, label, afterAmount] of RHYTHMS) {
    test(label, () => {
      expect(formatRecurringRhythm(rhythm(frequency, interval))).toBe(label);
      expect(rhythmAfterAmount(rhythm(frequency, interval))).toBe(afterAmount);
    });
  }

  test('days end as people say them', () => {
    const days = [1, 2, 3, 11, 12, 13, 21, 22, 31];
    expect(days.map((day) => formatRecurringRhythm(rhythm('monthly', 1, day)).slice(6))).toEqual([
      '1st',
      '2nd',
      '3rd',
      '11th',
      '12th',
      '13th',
      '21st',
      '22nd',
      '31st',
    ]);
  });
});
