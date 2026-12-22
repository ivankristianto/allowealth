import { describe, expect, test } from 'bun:test';
import type { FieldRule } from '@/lib/calculators/scenario';
import { useHappyDom } from '@/lib/test-helpers/happy-dom-globals';
import { bindFields, rateNotch } from './calculator-fields.client';

const RULES = {
  principal: { kind: 'amount' },
  rate: { kind: 'rate' },
  months: { kind: 'term' },
  question: { kind: 'question', options: ['amount', 'time'] },
} satisfies Record<string, FieldRule>;

const dom = useHappyDom(`
  <form>
    <div data-calc-field="principal"><input data-amount-input /><p data-field-error hidden></p></div>
    <div data-calc-field="rate">
      <input id="rate" data-rate-input /><p id="rate-error" hidden></p>
      <input type="range" min="0" max="20" step="0.0001" data-calc-slider />
    </div>
    <div data-calc-field="months">
      <input data-calc-part="years" /><input data-calc-part="months" /><p data-field-error hidden></p>
      <input type="range" min="1" max="50" data-calc-slider />
    </div>
    <div data-calc-field="question">
      <input type="radio" name="question" value="amount" checked />
      <input type="radio" name="question" value="time" />
    </div>
  </form>`);

function setUp() {
  const document = dom.window().document as unknown as Document;
  const field = (selector: string) => document.querySelector<HTMLInputElement>(selector)!;
  const type = (input: HTMLInputElement, value: string) => {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const paste = (input: HTMLInputElement, text: string) => {
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.assign(event, { clipboardData: { getData: () => text } });
    input.setSelectionRange(0, input.value.length);
    input.dispatchEvent(event);
  };
  return { field, type, paste, bound: bindFields(document.querySelector('form')!, RULES, 'IDR') };
}

describe('calculator fields', () => {
  test('an amount groups while typing and reads back as a plain value', () => {
    const { field, type, bound } = setUp();
    type(field('[data-amount-input]'), '12500000,5');
    expect(field('[data-amount-input]').value).toBe('12.500.000,5');
    expect(bound.principal!.read()).toBe('12500000.5');
  });

  test('a pasted amount keeps its value in either notation', () => {
    const { field, paste, bound } = setUp();
    paste(field('[data-amount-input]'), '1,234.50');
    expect(bound.principal!.read()).toBe('1234.5');
    paste(field('[data-amount-input]'), 'Rp9.876.543');
    expect(field('[data-amount-input]').value).toBe('9.876.543');
  });

  test('pasted text that is not an amount is refused, not rewritten', () => {
    const { field, paste, bound } = setUp();
    bound.principal!.write('5000');
    paste(field('[data-amount-input]'), '1.234,567.89');
    expect(bound.principal!.read()).toBe('5000');
    expect(field('[data-field-error]').hidden).toBe(false);
    expect(field('[data-amount-input]').getAttribute('aria-invalid')).toBe('true');
  });

  test('the rate and its slider follow each other', () => {
    const { field, type, bound } = setUp();
    const slider = field('[data-calc-field="rate"] [data-calc-slider]');
    type(field('#rate'), '6.25');
    expect(field('#rate').value).toBe('6,25');
    expect(slider.value).toBe('6.25');
    type(slider, '7.5');
    expect(field('#rate').value).toBe('7,5');
    expect(bound.rate!.read()).toBe('7.5');
  });

  test('a rate above the common range moves its slider instead of jumping', () => {
    const { field, type, bound } = setUp();
    const slider = field('[data-calc-field="rate"] [data-calc-slider]');
    type(field('#rate'), '25');
    expect(slider.value).toBe('25');
    expect(Number(slider.max)).toBeGreaterThan(25);
    type(slider, '24.9999');
    expect(bound.rate!.read()).toBe('24.75');
    type(slider, '10');
    expect(Number(slider.max)).toBeGreaterThan(25);
    type(field('#rate'), '10');
    expect(slider.max).toBe('20');
  });

  test('the term slider covers one month to 50 years', () => {
    const { field, type, bound } = setUp();
    const slider = field('[data-calc-field="months"] [data-calc-slider]');
    bound.months!.write('600');
    expect(slider.value).toBe('50');
    type(slider, '49');
    expect(bound.months!.read()).toBe('588');
    bound.months!.write('7');
    expect(slider.value).toBe('0');
    expect(slider.getAttribute('aria-valuetext')).toBe('7 months');
    type(slider, '50');
    expect(bound.months!.read()).toBe('600');
  });

  test('years and months read as one term, and the slider keeps the months', () => {
    const { field, type, bound } = setUp();
    expect(bound.months!.read()).toBe('');
    bound.months!.write('30');
    expect(field('[data-calc-part="years"]').value).toBe('2');
    expect(field('[data-calc-part="months"]').value).toBe('6');
    type(field('[data-calc-field="months"] [data-calc-slider]'), '10');
    expect(bound.months!.read()).toBe('126');
    type(field('[data-calc-part="years"]'), 'x3');
    expect(bound.months!.read()).toBe('42');
  });

  test('a question reads the picked radio and can be set', () => {
    const { field, bound } = setUp();
    expect(bound.question!.read()).toBe('amount');
    bound.question!.write('time');
    expect(field('[value="time"]').checked).toBe(true);
    expect(bound.question!.read()).toBe('time');
  });

  test('a rate between quarter points is where the slider stands', () => {
    const { field, type } = setUp();
    const slider = field('[data-calc-field="rate"] [data-calc-slider]');
    for (const rate of ['99.99', '99.9999', '6.13', '0.01']) {
      type(field('#rate'), rate);
      expect(slider.value).toBe(rate);
    }
  });
});

describe('rate notches', () => {
  for (const [moved, from, notch] of [
    [99.9899, 99.99, 99.75],
    [6.1299, 6.13, 6],
    [6.1301, 6.13, 6.25],
    [0, 0.01, 0],
    [5.0001, 5, 5.25],
    [4.9999, 5, 4.75],
    [99.9901, 99.99, 100],
    [100, 99.99, 100],
    [99.7501, 99.75, 100],
    [99.9999, 100, 99.75],
  ] as const) {
    test(`a step from ${from} towards ${moved} lands on ${notch}`, () => {
      expect(rateNotch(moved, from, false)).toBe(notch);
    });
  }

  test('a drag snaps to the nearest quarter point without running ahead', () => {
    expect(rateNotch(13.26, 13.25, true)).toBe(13.25);
    expect(rateNotch(13.4, 13.25, true)).toBe(13.5);
    expect(rateNotch(99.9999, 50, true)).toBe(100);
  });
});

test('restores, adds and removes dated fields with distinct labels and row errors', () => {
  const document = dom.window().document as unknown as Document;
  const form = document.querySelector('form')!;
  form.innerHTML = `<div data-calc-field="payments">
 <div data-entries></div>
 <template><fieldset>
 <div data-calc-field="time"><input data-calc-part="years"><input data-calc-part="months"><p data-field-error hidden></p></div>
 <div data-calc-field="value"><label for="payment">Payment</label><input data-amount-input id="payment" aria-describedby="payment-error"><p id="payment-error" data-field-error hidden></p></div>
 <button type="button" data-remove>Remove</button>
 </fieldset></template>
 <button type="button" data-add>Add</button></div>`;
  const payments = bindFields(
    form,
    { payments: { kind: 'schedule', value: 'amount' } },
    'IDR'
  ).payments!;
  payments.write('12:1000,18:2000');
  const inputs = form.querySelectorAll<HTMLInputElement>('[data-amount-input]');
  expect(inputs[1]!.value).toBe('2.000');
  expect(inputs[1]!.id).not.toBe(inputs[0]!.id);
  expect(form.querySelectorAll('label')[1]!.htmlFor).toBe(inputs[1]!.id);
  payments.showError(null, { 'payments.1.value': 'Too much' });
  expect(document.getElementById(inputs[1]!.getAttribute('aria-describedby')!)?.textContent).toBe(
    'Too much'
  );
  form.querySelector<HTMLButtonElement>('[data-remove]')!.click();
  expect(payments.read()).toBe('18:2000');
  form.querySelector<HTMLButtonElement>('[data-add]')!.click();
  expect(payments.read()).toBe('18:2000,:');
  payments.write('');
  expect(form.querySelectorAll('fieldset')).toHaveLength(0);
});
