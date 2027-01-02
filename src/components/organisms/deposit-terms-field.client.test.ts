import { describe, expect, test } from 'bun:test';
import { useHappyDom } from '@/lib/test-helpers/happy-dom-globals';
import { depositErrors, readDepositTerms, syncDepositTerms } from './deposit-terms-field.client';

const html = `
  <fieldset data-deposit-terms-field data-deposit-accounts="[]">
    <input id="deposit-rate" name="deposit_rate" aria-describedby="deposit-rate-error" />
    <p id="deposit-rate-error" hidden></p>
    <input name="deposit_start" value="2027-01-10" />
    <input name="deposit_maturity" value="2027-04-10" />
    <select data-deposit-payout></select>
  </fieldset>`;

describe('deposit terms in Add account', () => {
  const dom = useHappyDom(html);
  const field = () =>
    dom.window().document.querySelector('fieldset') as unknown as HTMLFieldSetElement;
  const rate = () =>
    dom.window().document.getElementById('deposit-rate') as unknown as HTMLInputElement;

  test('the rate is typed in the account currency and sent with a dot', () => {
    syncDepositTerms(field(), true, 'IDR');
    rate().value = '4.5x';
    rate().dispatchEvent(new Event('input'));
    expect(rate().value).toBe('4,5');
    expect(depositErrors(field(), 'IDR').deposit_rate).toBeUndefined();

    const form = new FormData();
    form.set('deposit_rate', rate().value);
    form.set('deposit_start', '2027-01-10');
    form.set('deposit_maturity', '2027-04-10');
    expect(readDepositTerms(form)).toMatchObject({ coupon_rate_pct: '4.5' });
  });

  test('every wrong deposit term gets its own message', () => {
    syncDepositTerms(field(), true, 'USD');
    const set = (name: string, value: string) => {
      const input = field().querySelector<HTMLInputElement>(`[name="${name}"]`);
      if (input) input.value = value;
    };
    set('deposit_start', '2027-01-10');
    set('deposit_maturity', '2027-01-10');
    expect(depositErrors(field(), 'USD')).toEqual({
      deposit_rate: 'Type the rate, for example 6.25.',
      deposit_maturity: 'Choose a day after it was placed.',
    });
    set('deposit_maturity', '');
    expect(depositErrors(field(), 'USD').deposit_maturity).toBe('Choose the day it matures.');
  });
});
