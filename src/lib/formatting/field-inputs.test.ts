import { describe, expect, test } from 'bun:test';
import { useHappyDom } from '@/lib/test-helpers/happy-dom-globals';
import { storedAmountInput } from './amount-input';
import { readRateField, rateInput } from './rate-input';

const html = `
  <form>
    <input id="amount" name="amount" value="1,000.5" />
    <input id="rate" name="rate" aria-describedby="rate-error" />
    <p id="rate-error" hidden></p>
  </form>`;

describe('form fields for amounts and rates', () => {
  const dom = useHappyDom(html);
  const byId = (id: string) =>
    dom.window().document.getElementById(id) as unknown as HTMLInputElement;
  const fire = (input: HTMLInputElement, type: string) => input.dispatchEvent(new Event(type));

  test('an amount rendered by the server keeps its stored decimals until someone edits it', () => {
    const amount = byId('amount');
    const handle = storedAmountInput(amount, 'JPY');
    expect(amount.value).toBe('1,000.5');
    fire(amount, 'focus');
    amount.value = '1,000.5x';
    fire(amount, 'input');
    fire(amount, 'blur');
    expect(handle.plain()).toBe('1000.5');

    fire(amount, 'focus');
    amount.value = '2000';
    fire(amount, 'input');
    fire(amount, 'blur');
    expect(amount.value).toBe('2,000');
  });

  test('a stored amount shows in the account currency and reads back at full precision', () => {
    const handle = storedAmountInput(byId('amount'), 'IDR');
    handle.showStored('600000.25', 'IDR');
    expect(byId('amount').value).toBe('600.000,25');
    expect(handle.plain()).toBe('600000.25');
  });

  test('a bad rate is reported under its own field, and a good one clears it', () => {
    const rate = byId('rate');
    const error = byId('rate-error');
    rateInput(rate, 'IDR');
    rate.value = '6,';
    expect(readRateField(rate, 'IDR', true)).toBeNull();
    expect(rate.getAttribute('aria-invalid')).toBe('true');
    expect(error.hidden).toBe(false);
    expect(error.textContent).toContain('for example 6,25');

    rate.value = '';
    expect(readRateField(rate, 'IDR', true)).toBeNull();
    expect(error.textContent).toBe('Type the rate, for example 6,25.');

    rate.value = '6,25';
    expect(readRateField(rate, 'IDR', true)).toBe('6.25');
    expect(rate.getAttribute('aria-invalid')).toBe('false');
    expect(error.hidden).toBe(true);
  });

  test('an empty optional rate is fine', () => {
    expect(readRateField(byId('rate'), 'USD', false)).toBe('');
  });
});
