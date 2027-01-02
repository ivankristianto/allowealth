import { beforeEach, describe, expect, test } from 'bun:test';
import { useHappyDom } from '@/lib/test-helpers/happy-dom-globals';
import type { FieldErrors } from './field-errors.client';
import { fieldRules } from './field-rules.client';

const slot = (name: string) => `<p data-field-error="${name}" hidden></p>`;
const html = `
  <dialog open><form novalidate>
    <div><input name="title" required />${slot('title')}</div>
    <div><input name="email" type="email" required />${slot('email')}</div>
    <div><input name="day" type="number" min="1" max="31" step="1" />${slot('day')}</div>
    <div><input name="rate" type="number" min="0" max="100" step="any" required />${slot('rate')}</div>
    <div><input name="placed" type="date" max="2027-03-09" />${slot('placed')}</div>
    <div id="hidden-field" style="display: none"><input name="unseen" required />${slot('unseen')}</div>
    <input name="off" required disabled />
  </form></dialog>`;

describe('fieldRules', () => {
  const dom = useHappyDom(html);
  const form = () => dom.window().document.querySelector('form') as unknown as HTMLFormElement;
  const field = (name: string) => form().elements.namedItem(name) as HTMLInputElement;
  const type = (name: string, value: string) => {
    field(name).value = value;
    field(name).dispatchEvent(new Event('input', { bubbles: true }));
  };
  const shown = () =>
    Object.fromEntries(
      Array.from(form().querySelectorAll<HTMLElement>('[data-field-error]:not([hidden])')).map(
        (element) => [element.dataset.fieldError, element.textContent]
      )
    );
  const missing = { title: 'Enter a title.', email: 'Enter an email address.' };

  beforeEach(() => {
    dom.window().HTMLElement.prototype.scrollIntoView = () => {};
    type('title', 'Rent');
    type('email', 'name@example.com');
    type('rate', '5');
  });

  test('accepts fields that keep their rules, and ignores hidden and disabled ones', () => {
    expect(fieldRules(form(), { missing }).refuse()).toBe(false);
    expect(shown()).toEqual({});
  });

  test('says what to do for each kind of wrong value and focuses the first', () => {
    const rules = fieldRules(form(), { missing });
    type('title', '');
    type('email', 'name');
    type('day', '40');
    type('rate', '101');
    type('placed', '2027-03-10');
    Object.defineProperty(field('placed'), 'validity', {
      value: { valid: false, rangeOverflow: true },
    });
    expect(rules.refuse()).toBe(true);
    expect(shown()).toEqual({
      title: 'Enter a title.',
      email: 'Enter a full email address, such as name@example.com.',
      day: 'Enter a whole number from 1 to 31.',
      rate: 'Enter a number from 0 to 100.',
      placed: 'Choose a date, Mar 9, 2027 or earlier.',
    });
    expect(form().ownerDocument.activeElement).toBe(field('title'));
    expect(field('title').getAttribute('aria-invalid')).toBe('true');
  });

  test('refuses a wrong value even when its message has no place', () => {
    form().querySelector('[data-field-error="title"]')!.remove();
    type('title', '');
    expect(fieldRules(form(), { missing }).refuse()).toBe(true);
  });

  test('updates and clears a shown message while typing, and adds none', () => {
    const rules = fieldRules(form(), { missing });
    type('email', '');
    rules.refuse();
    type('title', '');
    type('email', 'name');
    expect(shown()).toEqual({ email: 'Enter a full email address, such as name@example.com.' });
    type('email', 'name@example.com');
    expect(shown()).toEqual({});
    expect(field('email').getAttribute('aria-invalid')).toBe('false');
  });

  test("shows the form's own rules, and clears every message on reset and on close", () => {
    const check = (): FieldErrors =>
      field('title').value === 'Rent' ? { title: 'Use another title.' } : {};
    const rules = fieldRules(form(), { missing, check });
    rules.refuse();
    expect(shown()).toEqual({ title: 'Use another title.' });
    form().dispatchEvent(new Event('reset'));
    expect(shown()).toEqual({});
    rules.refuse();
    form().closest('dialog')!.dispatchEvent(new Event('close'));
    expect(shown()).toEqual({});
  });
});
