import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { useHappyDom } from '@/lib/test-helpers/happy-dom-globals';
import { switchMonth, wireCellAmounts } from './SchedulePage.client';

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
