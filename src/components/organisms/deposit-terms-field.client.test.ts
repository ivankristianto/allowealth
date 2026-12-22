import { describe, expect, test } from 'bun:test';
import { useHappyDom } from '@/lib/test-helpers/happy-dom-globals';
import { checkDepositRate, readDepositTerms, syncDepositTerms } from './deposit-terms-field.client';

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
    expect(checkDepositRate(field(), 'IDR')).toBe(true);

    const form = new FormData();
    form.set('deposit_rate', rate().value);
    form.set('deposit_start', '2027-01-10');
    form.set('deposit_maturity', '2027-04-10');
    expect(readDepositTerms(form)).toMatchObject({ coupon_rate_pct: '4.5' });
  });

  test('a missing rate is reported under the Rate field', () => {
    syncDepositTerms(field(), true, 'USD');
    expect(checkDepositRate(field(), 'USD')).toBe(false);
    const error = dom
      .window()
      .document.getElementById('deposit-rate-error') as unknown as HTMLElement | null;
    expect(error?.hidden).toBe(false);
    expect(error?.textContent).toBe('Type the rate, for example 6.25.');
    expect(rate().getAttribute('aria-invalid')).toBe('true');
  });
});
