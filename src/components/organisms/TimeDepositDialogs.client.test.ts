import { describe, expect, test } from 'bun:test';
import type { DepositDialogData } from '@/lib/accounts/deposit-row';
import { useHappyDom } from '@/lib/test-helpers/happy-dom-globals';
import { openDepositDialog, rolloverBody, submitDeposit } from './TimeDepositDialogs.client';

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

describe('roll over dialog', () => {
  const dom = useHappyDom(`
    <div data-deposit-dialogs data-deposit-accounts="[]" data-deposit-categories="[]">
      <dialog id="deposit-rollover-modal">
        <form data-deposit-form="rollover">
          <fieldset data-deposit-interest>
            <input name="interest_amount" />
            <select name="landing_account_id" data-deposit-accounts-select></select>
          </fieldset>
          <input type="radio" name="term" value="3" />
          <input type="radio" name="term" value="date" />
          <input type="date" name="maturity_date" />
          <input id="deposit-rollover-rate" name="coupon_rate_pct" aria-describedby="deposit-rollover-rate-error" />
          <p id="deposit-rollover-rate-error" hidden></p>
          <p data-deposit-error class="hidden"></p>
          <button type="submit">Start</button>
        </form>
      </dialog>
    </div>`);

  const deposit = (currency: string, interest: string): DepositDialogData => ({
    id: 'acc-deposit',
    name: 'Fixture deposit',
    currency,
    balance: 1000000,
    maturityDate: '2027-01-10',
    ratePct: '4.5',
    termMonths: 3,
    interest,
    interestOpen: true,
    payoutAccountId: '',
  });

  const open = (currency: string, interest: string) => {
    const document = dom.window().document;
    const root = document.querySelector('[data-deposit-dialogs]') as unknown as HTMLElement;
    openDepositDialog('rollover', deposit(currency, interest), root);
    const field = (name: string) =>
      document.querySelector(`[name="${name}"]`) as unknown as HTMLInputElement;
    return { document, field };
  };

  test('the stored interest and rate show in the deposit currency and keep their decimals', () => {
    const { field } = open('JPY', '1500.5');
    const interest = field('interest_amount');
    expect(interest.value).toBe('1,500.5');
    interest.dispatchEvent(new Event('focus'));
    interest.dispatchEvent(new Event('blur'));
    expect(interest.value).toBe('1,500.5');
    expect(field('coupon_rate_pct').value).toBe('4.5');
  });

  test('a bad rate stops the roll over and is reported under the Rate field', async () => {
    const { document, field } = open('IDR', '150000');
    expect(field('coupon_rate_pct').value).toBe('4,5');
    field('coupon_rate_pct').value = '6,';
    const form = document.querySelector('form') as unknown as HTMLFormElement;
    await submitDeposit('rollover', form);
    const error = document.getElementById('deposit-rollover-rate-error') as unknown as HTMLElement;
    expect(error.hidden).toBe(false);
    expect(error.textContent).toContain('for example 6,25');
    expect(field('coupon_rate_pct').getAttribute('aria-invalid')).toBe('true');
    expect(document.querySelector('[data-deposit-error]')?.textContent).toBe('');
  });
});
