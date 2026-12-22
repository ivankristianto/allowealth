import { describe, expect, test } from 'bun:test';
import { rolloverBody } from './TimeDepositDialogs.client';

describe('roll over', () => {
  test('a rate typed with a decimal comma is sent with a dot', () => {
    const form = new FormData();
    form.set('maturity_date', '2027-07-10');
    form.set('coupon_rate_pct', '4,75');
    expect(rolloverBody(form, 'IDR', false)).toEqual({
      maturity_date: '2027-07-10',
      coupon_rate_pct: '4.75',
      interest: null,
    });
  });
});
