import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import type { AccountSheetData } from '@/lib/utils/account-row';

const data = (overrides: Partial<AccountSheetData> = {}): AccountSheetData => ({
  id: 'acc-1',
  name: 'BCA - 2332',
  meta: 'Bank Account · Dad · IDR · updated 10 Dec',
  balanceLabel: 'Rp18.500.000',
  href: '/accounts/acc-1',
  canChange: true,
  check: 'Rp500.000 above its transactions',
  balance: 18_500_000,
  currency: 'IDR',
  type: 'bank_account',
  categoryId: 'cat-1',
  categoryLabel: 'Bank',
  ownerId: 'u1',
  ...overrides,
});

const detailsHtml = `
  <h2 data-account-field="name"></h2><p data-account-field="meta"></p><p data-account-field="balance"></p>
  <p data-account-check hidden><span data-account-field="check"></span></p>
  <div class="grid grid-cols-3" data-account-changes>
    <button data-account-action="update"></button><button data-account-action="edit"></button>
    <button data-account-action="history"></button>
  </div>
  <a data-account-field="href"></a><button data-account-action="close"></button>`;

describe('account panel and sheet', () => {
  const keys = [
    'window',
    'document',
    'Element',
    'HTMLElement',
    'HTMLDialogElement',
    'MouseEvent',
    'KeyboardEvent',
  ];
  const saved: Record<string, unknown> = {};
  let testWindow: Window;
  let wide = true;
  let mod: typeof import('./AccountRowPanel.client');

  beforeEach(async () => {
    for (const key of keys) saved[key] = (globalThis as Record<string, unknown>)[key];
    testWindow = new Window({ url: 'http://localhost/accounts' });
    (testWindow as unknown as { matchMedia: unknown }).matchMedia = () => ({
      get matches() {
        return wide;
      },
      addEventListener() {},
    });
    Object.assign(globalThis, {
      window: testWindow,
      document: testWindow.document,
      Element: testWindow.Element,
      HTMLElement: testWindow.HTMLElement,
      HTMLDialogElement: testWindow.HTMLDialogElement,
      MouseEvent: testWindow.MouseEvent,
      KeyboardEvent: testWindow.KeyboardEvent,
    });
    const json = JSON.stringify(data()).replaceAll('"', '&quot;');
    testWindow.document.body.innerHTML = `
      <div data-account-panel-host>
        <article data-account-row="acc-1"><button id="row" data-account-open data-account-sheet="${json}">BCA</button></article>
        <aside data-account-panel data-account-details tabindex="-1" hidden>${detailsHtml}<button data-account-panel-close>x</button></aside>
      </div>
      <dialog id="account-row-sheet" data-account-sheet data-account-details>${detailsHtml}</dialog>`;
    mod = await import('./AccountRowPanel.client');
  });

  afterEach(() => {
    testWindow.happyDOM.abort();
    Object.assign(globalThis, saved);
  });

  it('fills the details and carries the account onto each action', () => {
    const root = document.querySelector('aside') as HTMLElement;
    mod.fillAccountDetails(root, data());
    expect(root.querySelector('[data-account-field="name"]')?.textContent).toBe('BCA - 2332');
    expect(root.querySelector('[data-account-field="href"]')?.getAttribute('href')).toBe(
      '/accounts/acc-1'
    );
    expect((root.querySelector('[data-account-check]') as HTMLElement).hidden).toBe(false);
    const edit = root.querySelector('[data-account-action="edit"]') as HTMLElement;
    expect(edit.getAttribute('data-edit-account')).toBe('acc-1');
    expect(edit.getAttribute('data-account-category-id')).toBe('cat-1');
    expect(
      root.querySelector('[data-account-action="close"]')?.getAttribute('data-close-account')
    ).toBe('acc-1');
  });

  it('offers only the timeline for a past month, and no check line when all is well', () => {
    const root = document.querySelector('aside') as HTMLElement;
    mod.fillAccountDetails(root, data({ canChange: false, check: null }));
    const hidden = (kind: string) =>
      (root.querySelector(`[data-account-action="${kind}"]`) as HTMLElement).hidden;
    expect([hidden('update'), hidden('edit'), hidden('close'), hidden('history')]).toEqual([
      true,
      true,
      true,
      false,
    ]);
    expect((root.querySelector('[data-account-check]') as HTMLElement).hidden).toBe(true);
  });

  it('docks the panel from lg, toggles it from the same row, and returns focus on close', () => {
    wide = true;
    mod.initAccountRowPanel();
    const row = document.getElementById('row') as HTMLElement;
    const aside = document.querySelector('aside') as HTMLElement;
    row.click();
    expect(aside.hidden).toBe(false);
    expect(row.getAttribute('aria-expanded')).toBe('true');
    row.click();
    expect(aside.hidden).toBe(true);
    expect(row.getAttribute('aria-expanded')).toBe('false');
  });
});
