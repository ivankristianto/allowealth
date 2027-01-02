import { describe, expect, test } from 'bun:test';
import {
  editedPayments,
  editedSchedule,
  newPayments,
  paymentOutlook,
  type PaymentSchedule,
} from './next-payment';
import {
  farPaymentWarning,
  isBeyondAYear,
  nextPaymentLabel,
  outlookSentence,
  pausedSentence,
  resumedMessage,
  savedMessage,
} from './payment-words';

const TODAY = '2031-01-02';
const BILL: PaymentSchedule = {
  frequency: 'monthly',
  interval_count: 1,
  day_of_month: 28,
  start_date: '2031-01-01',
  end_date: null,
  total_occurrences: null,
  starting_occurrence_number: 1,
};

function sentence(change: Partial<PaymentSchedule> = {}): string {
  const schedule = { ...BILL, ...change };
  const ends = Boolean(schedule.end_date || schedule.total_occurrences);
  return outlookSentence('active', schedule, paymentOutlook(newPayments(schedule), TODAY, ends));
}

describe('the sentence under a new bill', () => {
  test('names the next payment', () => {
    expect(sentence()).toBe('Next: 28 January 2031. Keeps going until you stop it.');
  });
  test('counts an installment from the number of the next payment', () => {
    expect(sentence({ total_occurrences: 36, starting_occurrence_number: 31 })).toBe(
      'Next: 28 January 2031. Last: 28 June 2031. 6 payments to go.'
    );
  });
  test('uses the last day of shorter months, up to the end date', () => {
    expect(sentence({ day_of_month: 31, end_date: '2031-02-28' })).toBe(
      'Next: 31 January 2031. Last: 28 February 2031. 2 payments to go.'
    );
  });
  test('says which payments are already due', () => {
    expect(sentence({ start_date: '2030-10-01' })).toBe(
      '3 payments are already due, the first from 28 October 2030. Next: 28 January 2031. Keeps going until you stop it.'
    );
  });
  test('handles a start far ahead and nothing left', () => {
    expect(sentence({ start_date: '2032-06-01' })).toStartWith('Next: 28 June 2032.');
    expect(sentence({ end_date: '2031-01-10' })).toBe('No payments ahead.');
  });
});

test('the list shows the next date or the reason there is none', () => {
  expect(nextPaymentLabel('active', '2033-04-28', TODAY)).toBe('Next due 28 April 2033');
  expect(nextPaymentLabel('active', '2030-12-28', TODAY)).toBe('Overdue since 28 December 2030');
  expect(nextPaymentLabel('active', null, TODAY)).toBe('Ended');
  expect(nextPaymentLabel('paused', null, TODAY)).toBe('Paused');
  expect(nextPaymentLabel('cancelled', null, TODAY)).toBe('Cancelled');
});

test('a paused bill says what resuming does, before and after', () => {
  expect(pausedSentence('2031-02-28', 1)).toBe(
    'Paused. If you resume, the next payment is 28 February 2031. 1 missed payment is left out.'
  );
  expect(pausedSentence('2031-02-28')).toBe(
    'Paused. If you resume, the next payment is 28 February 2031.'
  );
  expect(pausedSentence(null, 2)).toBe(
    'Paused. No payments are ahead if you resume. 2 missed payments are left out.'
  );
  expect(resumedMessage('2031-02-28', 3)).toBe(
    'Resumed. The next payment is 28 February 2031. 3 missed payments are left out.'
  );
  expect(resumedMessage(null, 0)).toBe('Resumed. No payments are ahead.');
});

test('asks when nothing is due within 12 months', () => {
  expect(isBeyondAYear('2032-01-02', TODAY)).toBe(false);
  expect(isBeyondAYear('2032-01-03', TODAY)).toBe(true);
  expect(isBeyondAYear(null, TODAY)).toBe(true);
  expect(farPaymentWarning('2033-04-28')).toContain('28 April 2033');
  expect(savedMessage('active', '2031-01-28')).toBe('Saved. Next payment 28 January 2031.');
});

test('a number too large to count with still comes to an end', () => {
  const schedule = { ...BILL, start_date: '2030-01-01', starting_occurrence_number: 1e16 };
  const history = {
    doneOrSkippedNumbers: [1e16],
    lastDoneOrSkippedDate: '2030-12-28',
    openWithOverdue: [],
  };
  const saved = { schedule, history, today: TODAY };
  expect(Array.from(editedPayments(saved, {})).length).toBeLessThanOrEqual(10_000);
  expect(editedSchedule(saved, { interval_count: 3 }).interval_count).toBe(3);
});
