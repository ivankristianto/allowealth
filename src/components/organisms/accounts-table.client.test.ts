import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

describe('accounts-table client sorting', () => {
  let originalWindow: typeof globalThis.window | undefined;
  let originalDocument: typeof globalThis.document | undefined;
  let originalEvent: typeof globalThis.Event | undefined;
  let originalHTMLElement: typeof globalThis.HTMLElement | undefined;
  let originalHTMLTableRowElement: typeof globalThis.HTMLTableRowElement | undefined;
  let originalLocalStorage: typeof globalThis.localStorage | undefined;
  let initAccountsTableClient: typeof import('./accounts-table.client').initAccountsTableClient;
  let SORT_COLUMNS: typeof import('./accounts-table.client').SORT_COLUMNS;

  beforeEach(async () => {
    originalWindow = globalThis.window;
    originalDocument = globalThis.document;
    originalEvent = globalThis.Event;
    originalHTMLElement = globalThis.HTMLElement;
    originalHTMLTableRowElement = globalThis.HTMLTableRowElement;
    originalLocalStorage = globalThis.localStorage;

    const window = new Window({ url: 'http://localhost/accounts' });
    const { document } = window;
    (window as unknown as { SyntaxError: typeof SyntaxError }).SyntaxError = SyntaxError;

    (globalThis as Record<string, unknown>).window = window;
    (globalThis as Record<string, unknown>).document = document;
    (globalThis as Record<string, unknown>).Event = window.Event;
    (globalThis as Record<string, unknown>).HTMLElement = window.HTMLElement;
    (globalThis as Record<string, unknown>).HTMLTableRowElement = window.HTMLTableRowElement;

    document.body.innerHTML = `
      <section data-active-view="table">
        <div data-account-filter-controls data-default-view="table">
          <div data-view-toggle>
            <button type="button" data-view-mode="card" aria-pressed="false"></button>
            <button type="button" data-view-mode="table" aria-pressed="true"></button>
          </div>
        </div>
        <div data-view="card"></div>
        <div data-view="table">
          <div data-account-table>
            <table>
              <thead>
                <tr>
                  <th data-sort-key="balance" aria-sort="none">
                    <span data-sort-indicator="balance">
                      <svg data-sort-icon="neutral"></svg>
                      <svg data-sort-icon="asc" class="hidden"></svg>
                      <svg data-sort-icon="desc" class="hidden"></svg>
                    </span>
                  </th>
                  <th data-sort-key="updated" aria-sort="none">
                    <span data-sort-indicator="updated">
                      <svg data-sort-icon="neutral"></svg>
                      <svg data-sort-icon="asc" class="hidden"></svg>
                      <svg data-sort-icon="desc" class="hidden"></svg>
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr data-group-header="liquid"></tr>
                <tr data-account-table-row="high" data-sort-balance="100" data-sort-updated="200"></tr>
                <tr data-history-wrapper="high-history" data-account-id="high"></tr>
                <tr data-account-table-row="mid" data-sort-balance="50" data-sort-updated="100"></tr>
                <tr data-history-wrapper="mid-history" data-account-id="mid"></tr>
                <tr data-account-table-row="low" data-sort-balance="10" data-sort-updated="300"></tr>
                <tr data-history-wrapper="low-history" data-account-id="low"></tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>
    `;

    ({ initAccountsTableClient, SORT_COLUMNS } = await import('./accounts-table.client'));
  });

  afterEach(() => {
    document.dispatchEvent(new Event('astro:before-swap'));
    (globalThis as Record<string, unknown>).window = originalWindow;
    (globalThis as Record<string, unknown>).document = originalDocument;
    (globalThis as Record<string, unknown>).Event = originalEvent;
    (globalThis as Record<string, unknown>).HTMLElement = originalHTMLElement;
    (globalThis as Record<string, unknown>).HTMLTableRowElement = originalHTMLTableRowElement;
    (globalThis as Record<string, unknown>).localStorage = originalLocalStorage;
  });

  function getRowOrder(): string[] {
    return Array.from(document.querySelectorAll('[data-account-table-row]')).map(
      (row) => row.getAttribute('data-account-table-row') || ''
    );
  }

  function getTableSequence(): string[] {
    return Array.from(document.querySelectorAll('tbody tr')).map((row) => {
      return (
        row.getAttribute('data-account-table-row') ||
        row.getAttribute('data-history-wrapper') ||
        row.getAttribute('data-group-header') ||
        ''
      );
    });
  }

  it('applies balance descending as the default table sort on init', () => {
    initAccountsTableClient();

    expect(getRowOrder()).toEqual(['high', 'mid', 'low']);
    expect(document.querySelector('[data-sort-key="balance"]')?.getAttribute('aria-sort')).toBe(
      'descending'
    );
  });

  it('sorts updated ascending on the first click', () => {
    initAccountsTableClient();

    const updatedHeader = document.querySelector('[data-sort-key="updated"]');
    if (!updatedHeader) {
      throw new Error('Expected updated sort header');
    }

    updatedHeader.dispatchEvent(new Event('click', { bubbles: true }));

    expect(getRowOrder()).toEqual(['mid', 'high', 'low']);
    expect(updatedHeader.getAttribute('aria-sort')).toBe('ascending');
  });

  it('shows the correct sort icon for the active column', () => {
    initAccountsTableClient();

    const balanceIndicator = document.querySelector('[data-sort-indicator="balance"]')!;
    const updatedIndicator = document.querySelector('[data-sort-indicator="updated"]')!;

    // Balance is default sort (descending) - desc icon visible, others hidden
    expect(
      balanceIndicator.querySelector('[data-sort-icon="neutral"]')!.classList.contains('hidden')
    ).toBe(true);
    expect(
      balanceIndicator.querySelector('[data-sort-icon="desc"]')!.classList.contains('hidden')
    ).toBe(false);
    expect(
      balanceIndicator.querySelector('[data-sort-icon="asc"]')!.classList.contains('hidden')
    ).toBe(true);

    // Updated is not active - neutral icon visible
    expect(
      updatedIndicator.querySelector('[data-sort-icon="neutral"]')!.classList.contains('hidden')
    ).toBe(false);
    expect(
      updatedIndicator.querySelector('[data-sort-icon="asc"]')!.classList.contains('hidden')
    ).toBe(true);
    expect(
      updatedIndicator.querySelector('[data-sort-icon="desc"]')!.classList.contains('hidden')
    ).toBe(true);

    // Click updated - should show asc icon
    document
      .querySelector('[data-sort-key="updated"]')!
      .dispatchEvent(new Event('click', { bubbles: true }));
    expect(
      updatedIndicator.querySelector('[data-sort-icon="asc"]')!.classList.contains('hidden')
    ).toBe(false);
    expect(
      updatedIndicator.querySelector('[data-sort-icon="neutral"]')!.classList.contains('hidden')
    ).toBe(true);

    // Balance should revert to neutral
    expect(
      balanceIndicator.querySelector('[data-sort-icon="neutral"]')!.classList.contains('hidden')
    ).toBe(false);
  });

  it('keeps companion history rows attached to their sorted account rows', () => {
    initAccountsTableClient();

    const updatedHeader = document.querySelector('[data-sort-key="updated"]');
    if (!updatedHeader) {
      throw new Error('Expected updated sort header');
    }

    updatedHeader.dispatchEvent(new Event('click', { bubbles: true }));

    expect(getTableSequence()).toEqual([
      'liquid',
      'mid',
      'mid-history',
      'high',
      'high-history',
      'low',
      'low-history',
    ]);
  });

  it('switches views through data-active-view, never a hidden class on the views', () => {
    window.localStorage.removeItem('accounts-view-mode');
    initAccountsTableClient();

    const page = document.querySelector<HTMLElement>('[data-active-view]')!;
    const views = Array.from(document.querySelectorAll<HTMLElement>('[data-view]'));
    const classesBefore = views.map((view) => view.className);
    expect(page.dataset.activeView).toBe('table');

    document.querySelector<HTMLButtonElement>('[data-view-mode="card"]')!.click();
    expect(page.dataset.activeView).toBe('card');
    expect(window.localStorage.getItem('accounts-view-mode')).toBe('card');
    expect(document.querySelector('[data-view-mode="card"]')!.getAttribute('aria-pressed')).toBe(
      'true'
    );

    document.querySelector<HTMLButtonElement>('[data-view-mode="table"]')!.click();
    expect(page.dataset.activeView).toBe('table');
    expect(views.map((view) => view.className)).toEqual(classesBefore);
  });

  it('opens on the stored view', () => {
    window.localStorage.setItem('accounts-view-mode', 'card');
    initAccountsTableClient();

    expect(document.querySelector<HTMLElement>('[data-active-view]')!.dataset.activeView).toBe(
      'card'
    );
  });

  // The client sorts by row.dataset.sort<Column>; a row without the attribute sorts as ''
  it('sorts by values AccountTableRow renders for every column', () => {
    const row = readFileSync('src/components/molecules/AccountTableRow.astro', 'utf8');

    expect(SORT_COLUMNS.filter((column) => !row.includes(`data-sort-${column}=`))).toEqual([]);
  });
});
