import { afterEach, beforeEach, describe, expect, it, jest } from 'bun:test';
import { Window } from 'happy-dom';

describe('AccountSearch client behavior', () => {
  const saved: Record<string, unknown> = {};
  const globals = [
    'window',
    'document',
    'Event',
    'KeyboardEvent',
    'HTMLElement',
    'HTMLInputElement',
  ];
  let initAccountSearch: typeof import('./AccountSearch.client').initAccountSearch;

  beforeEach(async () => {
    for (const key of globals) saved[key] = (globalThis as Record<string, unknown>)[key];
    const window = new Window({ url: 'http://localhost/accounts' });
    (window as unknown as { SyntaxError: typeof SyntaxError }).SyntaxError = SyntaxError;
    Object.assign(globalThis, {
      window,
      document: window.document,
      Event: window.Event,
      KeyboardEvent: window.KeyboardEvent,
      HTMLElement: window.HTMLElement,
      HTMLInputElement: window.HTMLInputElement,
    });

    window.document.body.innerHTML = `
      <input type="search" data-account-search value="" />
      <div data-account-list>
        <section data-account-group="liquid">
          <article data-account-row="a1" data-account-name="bca - 2332"></article>
          <article data-account-row="a2" data-account-name="savings"></article>
        </section>
        <section data-account-group="debt">
          <article data-account-row="d1" data-account-name="car loan"></article>
        </section>
      </div>
      <div data-account-search-no-results class="hidden"></div>
    `;

    ({ initAccountSearch } = await import('./AccountSearch.client'));
    // The search debounces input; fake time skips the wait instead of sleeping through it
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    document.dispatchEvent(new Event('astro:before-swap'));
    Object.assign(globalThis, saved);
  });

  function search(value: string) {
    const input = document.querySelector<HTMLInputElement>('[data-account-search]')!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    jest.advanceTimersByTime(200);
  }

  const hidden = (selector: string) =>
    document.querySelector(selector)!.classList.contains('hidden');

  it('hides rows that do not match, and a group with no matching rows', () => {
    initAccountSearch();
    search('bca');

    expect(hidden('[data-account-row="a1"]')).toBe(false);
    expect(hidden('[data-account-row="a2"]')).toBe(true);
    expect(hidden('[data-account-group="liquid"]')).toBe(false);
    expect(hidden('[data-account-group="debt"]')).toBe(true);
    expect(hidden('[data-account-search-no-results]')).toBe(true);
  });

  it('shows the no-results line when nothing matches, and restores all on Escape', () => {
    initAccountSearch();
    search('zzz');
    expect(hidden('[data-account-search-no-results]')).toBe(false);

    const input = document.querySelector<HTMLInputElement>('[data-account-search]')!;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(input.value).toBe('');
    expect(hidden('[data-account-group="debt"]')).toBe(false);
    expect(hidden('[data-account-row="a2"]')).toBe(false);
    expect(hidden('[data-account-search-no-results]')).toBe(true);
  });
});
