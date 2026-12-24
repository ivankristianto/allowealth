import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { useHappyDom } from '@/lib/test-helpers/happy-dom-globals';
import {
  attachTermsNumbers,
  payoutOptionShown,
  payoutToSend,
  saveTerms,
  switchMonth,
  termNumbersToSend,
  wireCellAmounts,
} from './SchedulePage.client';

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

describe('holding form numbers', () => {
  const globals = ['window', 'document', 'HTMLElement', 'HTMLInputElement', 'Event'] as const;
  const saved = new Map<string, PropertyDescriptor | undefined>();
  let window: Window;
  let form: HTMLFormElement;
  const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
  const read = (name: string) => field(name).value;

  beforeEach(() => {
    for (const key of globals) saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    window = new Window({ url: 'http://localhost/schedule' });
    Object.assign(globalThis, {
      window,
      document: window.document,
      HTMLElement: window.HTMLElement,
      HTMLInputElement: window.HTMLInputElement,
      Event: window.Event,
    });
    window.document.body.innerHTML = `
      <form>
        <input name="principal" data-amount-input />
        <input name="coupon_rate_pct" />
        <input name="purchase_price" data-amount-input />
      </form>`;
    form = window.document.querySelector('form') as unknown as HTMLFormElement;
  });

  afterEach(async () => {
    await window.happyDOM.close();
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete (globalThis as Record<string, unknown>)[key];
    }
  });

  function type(name: string, value: string) {
    field(name).value = value;
    field(name).dispatchEvent(new Event('input'));
  }

  test('stored values show formatted, and an unchanged save sends them back as stored', () => {
    const numbers = attachTermsNumbers(form);
    field('principal').value = '30000000.5';
    field('coupon_rate_pct').value = '6.125';
    field('purchase_price').value = '29750000.25';
    numbers.showStoredIn('IDR');

    expect([read('principal'), read('coupon_rate_pct'), read('purchase_price')]).toEqual([
      '30.000.000,5',
      '6,125',
      '29.750.000,25',
    ]);
    expect(termNumbersToSend(read, 'IDR')).toEqual({
      principal: '30000000.5',
      coupon_rate_pct: '6.125',
      purchase_price: '29750000.25',
    });
  });

  test('a yen amount stored with a fraction is shown and saved back as stored', () => {
    const numbers = attachTermsNumbers(form);
    field('principal').value = '1000.5';
    numbers.showStoredIn('JPY');
    field('principal').dispatchEvent(new Event('focus'));
    field('principal').dispatchEvent(new Event('blur'));
    expect(read('principal')).toBe('1,000.5');

    field('principal').dispatchEvent(new Event('focus'));
    type('principal', '1,000.5x');
    field('principal').dispatchEvent(new Event('blur'));
    expect(read('principal')).toBe('1,000.5');
    expect(termNumbersToSend(read, 'JPY')).toMatchObject({ principal: '1000.5' });
  });

  test('typing groups amounts and keeps only digits and one separator in the rate', () => {
    attachTermsNumbers(form).showStoredIn('IDR');
    type('principal', '30000000');
    type('coupon_rate_pct', 'ssss');
    expect([read('principal'), read('coupon_rate_pct')]).toEqual(['30.000.000', '']);
    type('coupon_rate_pct', '6.25x');
    expect(read('coupon_rate_pct')).toBe('6,25');
  });

  test('a second decimal separator typed into the rate is ignored', () => {
    attachTermsNumbers(form).showStoredIn('IDR');
    type('coupon_rate_pct', '6,2');
    type('coupon_rate_pct', '6,2,');
    expect(read('coupon_rate_pct')).toBe('6,2');
    type('coupon_rate_pct', '.6,2');
    expect(read('coupon_rate_pct')).toBe('6,2');
  });

  test('a yen amount the person retypes is rounded to whole yen on leaving the field', () => {
    attachTermsNumbers(form).showStoredIn('JPY');
    field('principal').dispatchEvent(new Event('focus'));
    type('principal', '1000.4');
    field('principal').dispatchEvent(new Event('blur'));
    expect(read('principal')).toBe('1,000');
  });

  test('picking an account in another currency keeps the typed amounts', () => {
    const numbers = attachTermsNumbers(form);
    numbers.showStoredIn('IDR');
    field('principal').value = '1.250.000,5';
    field('coupon_rate_pct').value = '6,5';
    numbers.retypeIn('USD');

    expect([read('principal'), read('coupon_rate_pct')]).toEqual(['1,250,000.5', '6.5']);
    expect(termNumbersToSend(read, 'USD')).toEqual({
      principal: '1250000.5',
      coupon_rate_pct: '6.5',
      purchase_price: null,
    });
  });

  test('a rate the API would refuse is not sent', () => {
    field('principal').value = '1000';
    field('coupon_rate_pct').value = '6,';
    const sent = termNumbersToSend(read, 'IDR');
    expect('rateProblem' in sent && sent.rateProblem).toContain('for example 6,25');
  });
});

describe('month dialog amounts', () => {
  const dom = useHappyDom(`
    <div data-cell-body>
      <div data-schedule-editor data-currency="JPY">
        <form data-override-form><input name="amount" value="1,000.5" /></form>
        <form data-payment-form><input name="amount" value="2,500" /></form>
      </div>
    </div>`);

  test('amounts from the server keep their stored decimals and group what is typed', () => {
    const document = dom.window().document;
    wireCellAmounts(document.querySelector('[data-cell-body]') as unknown as HTMLElement);
    const [override, paid] = Array.from(
      document.querySelectorAll('input[name="amount"]')
    ) as unknown as HTMLInputElement[];
    override!.dispatchEvent(new Event('focus'));
    override!.dispatchEvent(new Event('blur'));
    expect(override!.value).toBe('1,000.5');
    paid!.value = '1234567';
    paid!.dispatchEvent(new Event('input'));
    expect(paid!.value).toBe('1,234,567');
  });
});

describe('switching the month in the dialog', () => {
  const dialogBody = (month: string, amount: string) => `
    <div data-schedule-editor data-account-id="bond" data-month="${month}" data-currency="IDR">
      <div data-unsaved hidden><button data-unsaved-keep></button></div>
      <p data-switch-error hidden></p>
      <div data-cell-scroll>
        <form data-override-form><input name="amount" value="${amount}" /></form>
        <button data-holding-month data-month="2027-04"></button>
        <button data-holding-month data-month="2027-05"></button>
      </div>
    </div>`;
  const dom = useHappyDom(`<div data-cell-body>${dialogBody('2027-04', '1.000')}</div>`);
  let requests: string[];
  let answer: () => Response;
  let originalFetch: typeof fetch;
  let parser: PropertyDescriptor | undefined;
  const body = () =>
    dom.window().document.querySelector('[data-cell-body]') as unknown as HTMLElement;
  const shown = () => body().querySelector<HTMLElement>('[data-schedule-editor]')!.dataset.month;
  const input = () => body().querySelector<HTMLInputElement>('input')!;
  const hidden = (selector: string) => body().querySelector<HTMLElement>(selector)!.hidden;

  beforeEach(() => {
    parser = Object.getOwnPropertyDescriptor(globalThis, 'DOMParser');
    Object.assign(globalThis, { DOMParser: dom.window().DOMParser });
    requests = [];
    answer = () => new Response(dialogBody('2027-05', '2.000'));
    originalFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string) => {
      requests.push(String(url));
      return answer();
    }) as unknown as typeof fetch;
    wireCellAmounts(body());
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (parser) Object.defineProperty(globalThis, 'DOMParser', parser);
    else delete (globalThis as Record<string, unknown>).DOMParser;
  });

  test('the whole dialog moves to the picked month and its bar takes focus', async () => {
    await switchMonth(body(), '2027-05');
    expect(requests).toHaveLength(1);
    expect(requests[0]).toContain('month=2027-05');
    expect(shown()).toBe('2027-05');
    expect(input().value).toBe('2.000');
    expect((document.activeElement as HTMLElement).dataset.month).toBe('2027-05');
    expect(body().inert).toBe(false);
  });

  test('a typed amount stops the switch until it is discarded', async () => {
    input().value = '1.500';
    await switchMonth(body(), '2027-05');
    expect(requests).toEqual([]);
    expect(hidden('[data-unsaved]')).toBe(false);
    expect(input().value).toBe('1.500');

    await switchMonth(body(), '2027-05', { discard: true });
    expect(shown()).toBe('2027-05');
  });

  test('a month that cannot be loaded leaves the dialog on the one it shows', async () => {
    answer = () => new Response('', { status: 500 });
    await switchMonth(body(), '2027-05');
    expect(shown()).toBe('2027-04');
    expect(hidden('[data-switch-error]')).toBe(false);
    expect(body().inert).toBe(false);
  });
});

describe('holding form rate error', () => {
  const dom = useHappyDom(`
    <form data-terms-form data-account-id="acc-bond" data-currency="IDR">
      <input name="instrument_group" value="government_bond" />
      <input name="frequency" value="monthly" />
      <input name="principal" value="1.000.000" />
      <input id="terms-rate" name="coupon_rate_pct" value="6," data-rate-input aria-describedby="terms-rate-error" />
      <p id="terms-rate-error" hidden></p>
      <input name="purchase_price" />
      <p data-terms-error class="hidden"></p>
      <button type="submit">Save</button>
    </form>`);

  test('a bad rate is shown under the Rate field, not at the foot of the form', async () => {
    const document = dom.window().document;
    await saveTerms(document.querySelector('form') as unknown as HTMLFormElement);
    const error = document.getElementById('terms-rate-error') as unknown as HTMLElement;
    expect(error.hidden).toBe(false);
    expect(error.textContent).toContain('for example 6,25');
    expect(document.getElementById('terms-rate')?.getAttribute('aria-invalid')).toBe('true');
    expect(document.querySelector('[data-terms-error]')?.classList.contains('hidden')).toBe(true);
  });
});
