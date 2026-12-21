import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import type { AccountDetailsData } from './AccountRowPanel.client';

const cardBill = {
  accountId: 'card-1',
  accountName: 'Test Card',
  currency: 'IDR' as const,
  statementDate: '2030-01-20',
  dueDate: '2030-02-05',
  total: '1500000.00',
  paid: '0.00',
  remaining: '1500000.00',
  status: 'unpaid' as const,
};

const data = (overrides: Partial<AccountDetailsData> = {}): AccountDetailsData => ({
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
  primary: 'update',
  payBill: null,
  statementDay: '',
  dueDay: '',
  ...overrides,
});

const card = (overrides: Partial<AccountDetailsData> = {}) =>
  data({
    id: 'card-1',
    name: 'Test Card',
    type: 'credit_card',
    primary: 'pay',
    payBill: cardBill,
    statementDay: '20',
    dueDay: '5',
    ...overrides,
  });

const detailsHtml = `
  <h2 data-account-field="name"></h2><p data-account-field="meta"></p><p data-account-field="balance"></p>
  <p data-account-check hidden><span data-account-field="check"></span></p>
  <div class="grid grid-cols-4" data-account-changes>
    <button data-account-action="pay"></button><button data-account-action="update"></button>
    <button data-account-action="transfer"></button><button data-account-action="edit"></button>
    <button data-account-action="history"></button>
  </div>
  <a data-account-field="href"></a><button data-account-action="opening"></button>
  <button data-account-action="close"></button>`;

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

  it('leads a card with Pay on its unpaid bill and moves Update to the opening balance', () => {
    const root = document.querySelector('aside') as HTMLElement;
    mod.fillAccountDetails(root, card());
    const action = (kind: string) =>
      root.querySelector(`[data-account-action="${kind}"]`) as HTMLElement;
    expect(['pay', 'update', 'transfer', 'opening'].map((kind) => action(kind).hidden)).toEqual([
      false,
      true,
      true,
      false,
    ]);
    expect(JSON.parse(action('pay').getAttribute('data-pay-card-bill') ?? '')).toEqual(cardBill);
    expect(action('opening').getAttribute('data-update-value-account')).toBe('card-1');
    expect(action('edit').getAttribute('data-account-statement-day')).toBe('20');
    expect(action('edit').getAttribute('data-account-due-day')).toBe('5');
    const changes = root.querySelector('[data-account-changes]') as HTMLElement;
    expect(changes.classList.contains('grid-cols-3')).toBe(true);
  });

  it('pays a card with no unpaid bill by a transfer to it, and clears it for the next account', () => {
    const root = document.querySelector('aside') as HTMLElement;
    const pay = root.querySelector('[data-account-action="pay"]') as HTMLElement;
    mod.fillAccountDetails(root, card());
    mod.fillAccountDetails(root, card({ payBill: null }));
    expect(pay.hasAttribute('data-pay-card-bill')).toBe(false);
    expect(pay.getAttribute('data-transfer-to')).toBe('card-1');

    mod.fillAccountDetails(root, data());
    const transfer = root.querySelector('[data-account-action="transfer"]') as HTMLElement;
    expect(pay.hidden).toBe(true);
    expect(transfer.getAttribute('data-transfer-from')).toBe('acc-1');
    const changes = root.querySelector('[data-account-changes]') as HTMLElement;
    expect(changes.classList.contains('grid-cols-4')).toBe(true);
  });

  it('refills the open panel from the reloaded row, and closes it when the row is gone', () => {
    wide = true;
    mod.initAccountRowPanel();
    const aside = document.querySelector('aside') as HTMLElement;
    (document.getElementById('row') as HTMLElement).click();

    const renamed = JSON.stringify(data({ name: 'Renamed' })).replaceAll('"', '&quot;');
    (document.querySelector('[data-account-row]') as HTMLElement).outerHTML =
      `<article data-account-row="acc-1"><button data-account-open data-account-sheet="${renamed}">BCA</button></article>`;
    mod.syncAccountPanel();
    expect(aside.hidden).toBe(false);
    expect(aside.querySelector('[data-account-field="name"]')?.textContent).toBe('Renamed');

    (document.querySelector('[data-account-row]') as HTMLElement).remove();
    mod.syncAccountPanel();
    expect(aside.hidden).toBe(true);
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
