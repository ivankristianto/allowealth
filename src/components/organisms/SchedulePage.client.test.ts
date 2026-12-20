import { describe, expect, test } from 'bun:test';
import { payoutToSend } from './SchedulePage.client';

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
