import { describe, expect, test } from 'bun:test';
import { payoutOptionShown, payoutToSend } from './SchedulePage.client';

describe('payoutToSend', () => {
  test('a prefilled suggestion left alone is not sent, so it stays a suggestion', () => {
    expect(payoutToSend('acc-bank', 'acc-bank', false)).toBeUndefined();
  });

  test('a suggestion the person picked is stored', () => {
    expect(payoutToSend('acc-bank', 'acc-bank', true)).toBe('acc-bank');
  });

  test('another account, a stored account and an emptied field are sent as they are', () => {
    expect(payoutToSend('acc-joint', 'acc-bank', false)).toBe('acc-joint');
    // A stored account is never a suggestion, so re-saving keeps sending it
    expect(payoutToSend('acc-stored', '', false)).toBe('acc-stored');
    expect(payoutToSend('', 'acc-bank', true)).toBeNull();
    expect(payoutToSend('', '', false)).toBeNull();
  });
});

describe('payoutOptionShown', () => {
  const option = (currency: string, closed = false, inTopGroup = false) => ({
    currency,
    closed,
    inTopGroup,
  });

  test('an open account in the holding currency can be picked, another currency cannot', () => {
    expect(payoutOptionShown(option('IDR'), 'IDR')).toBe(true);
    expect(payoutOptionShown(option('USD'), 'IDR')).toBe(false);
  });

  test("another holding's closed account is hidden; this holding's own shows on top", () => {
    expect(payoutOptionShown(option('IDR', true), 'IDR')).toBe(false);
    expect(payoutOptionShown(option('IDR', true, true), 'IDR')).toBe(true);
    expect(payoutOptionShown(option('USD', true, true), 'IDR')).toBe(false);
  });
});
