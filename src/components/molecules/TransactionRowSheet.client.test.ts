import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import type { RowSheetData } from '@/lib/utils/transaction-row';

function rowData(id: string, title: string): RowSheetData {
  return {
    id,
    title,
    signedAmount: '−18.500',
    isIncome: false,
    date: 'Fri, 4 Dec 2026',
    category: 'Groceries',
    account: 'Cash',
    addedBy: '',
    isRecurring: false,
    hasHistory: false,
    canChange: true,
    convertToRecurringHref: '',
    editPayload: null,
    deleteDetails: null,
  } as unknown as RowSheetData;
}

function rowHtml(id: string, title: string): string {
  const json = JSON.stringify(rowData(id, title)).replaceAll('"', '&quot;');
  return `<article data-transaction-card data-transaction-id="${id}">
    <button id="row-${id}" aria-haspopup="dialog" data-row-open data-row-sheet="${json}">${title}</button>
  </article>`;
}

describe('docked row panel', () => {
  let testWindow: Window;
  let originals: Record<string, unknown>;
  let wide = true;
  let mediaListeners: Array<(event: { matches: boolean }) => void> = [];
  const setWide = (matches: boolean) => {
    wide = matches;
    mediaListeners.forEach((listener) => listener({ matches }));
  };

  beforeEach(() => {
    originals = {
      window: globalThis.window,
      document: globalThis.document,
      Element: globalThis.Element,
      HTMLElement: globalThis.HTMLElement,
      KeyboardEvent: globalThis.KeyboardEvent,
      CSS: globalThis.CSS,
    };
    testWindow = new Window({ url: 'http://localhost/' });
    Object.assign(globalThis, {
      window: testWindow,
      document: testWindow.document,
      Element: testWindow.Element,
      HTMLElement: testWindow.HTMLElement,
      KeyboardEvent: testWindow.KeyboardEvent,
      CSS: { escape: (value: string) => value },
    });
    wide = true;
    mediaListeners = [];
    testWindow.matchMedia = ((query: string) => ({
      matches: wide,
      media: query,
      addEventListener: (_type: string, listener: (event: { matches: boolean }) => void) =>
        mediaListeners.push(listener),
    })) as never;
    document.body.innerHTML = `
      <div data-row-panel-host>
        <div id="list">${rowHtml('t1', 'Milk')}${rowHtml('t2', 'Bread')}${rowHtml('t3', 'Eggs')}</div>
        <aside id="panel" tabindex="-1" hidden data-row-panel data-row-details>
          <h2 id="title" data-sheet-field="title"></h2>
          <p data-sheet-field="amount"></p>
          <button id="close" data-row-panel-close>Close</button>
          <p id="status" data-row-panel-status></p>
        </aside>
      </div>
      <dialog id="transaction-row-sheet" data-row-sheet data-row-details>
        <h2 data-sheet-field="title"></h2>
      </dialog>`;
    // happy-dom lays nothing out; treat every element as rendered.
    testWindow.HTMLElement.prototype.getClientRects = function () {
      return [{}] as never;
    };
    testWindow.HTMLElement.prototype.scrollIntoView = () => {};
  });

  afterEach(() => {
    testWindow.close();
    Object.assign(globalThis, originals);
  });

  const el = (id: string) => document.getElementById(id) as unknown as HTMLElement;
  const press = (target: HTMLElement, key: string) =>
    target.dispatchEvent(
      new testWindow.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }) as never
    );

  it('fills the panel instead of the sheet from lg and moves focus into it', async () => {
    const { openRowSheet } = await import('./TransactionRowSheet.client');
    const sheet = el('transaction-row-sheet') as unknown as HTMLDialogElement;
    let modal = 0;
    sheet.showModal = () => {
      modal += 1;
    };

    openRowSheet(el('row-t2'));
    expect(modal).toBe(0);
    expect(el('panel').hidden).toBe(false);
    expect(el('title').textContent).toBe('Bread');
    expect(el('row-t2').getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(el('panel'));

    // Another row switches the panel; only that row is marked
    openRowSheet(el('row-t1'));
    expect(el('title').textContent).toBe('Milk');
    expect(el('row-t2').hasAttribute('aria-expanded')).toBe(false);
  });

  it('opens the modal sheet below lg', async () => {
    const { openRowSheet } = await import('./TransactionRowSheet.client');
    wide = false;
    const sheet = el('transaction-row-sheet') as unknown as HTMLDialogElement;
    let modal = 0;
    sheet.showModal = () => {
      modal += 1;
    };
    openRowSheet(el('row-t1'));
    expect(modal).toBe(1);
    expect(el('panel').hidden).toBe(true);
  });

  it('closes on Escape and returns focus to the row', async () => {
    const { initRowPanel, openRowSheet } = await import('./TransactionRowSheet.client');
    initRowPanel();
    openRowSheet(el('row-t2'));
    press(el('panel'), 'Escape');
    expect(el('panel').hidden).toBe(true);
    expect(el('row-t2').getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(el('row-t2'));

    openRowSheet(el('row-t3'));
    el('close').click();
    expect(el('panel').hidden).toBe(true);
    expect(document.activeElement).toBe(el('row-t3'));
  });

  it('moves between rows with the arrow keys and announces the new row', async () => {
    const { initRowPanel, openRowSheet } = await import('./TransactionRowSheet.client');
    initRowPanel();
    openRowSheet(el('row-t1'));
    press(el('panel'), 'ArrowDown');
    expect(el('title').textContent).toBe('Bread');
    expect(el('status').textContent).toBe('Bread, −18.500');
    expect(document.activeElement).toBe(el('panel'));
    press(el('panel'), 'ArrowUp');
    press(el('panel'), 'ArrowUp');
    expect(el('title').textContent).toBe('Milk');

    // From a focused row, focus walks the list and the panel follows
    el('row-t1').focus();
    press(el('row-t1'), 'ArrowDown');
    expect(document.activeElement).toBe(el('row-t2'));
    expect(el('title').textContent).toBe('Bread');
  });

  it('follows the transaction across a list reload and closes when it is gone', async () => {
    const { openRowSheet, syncRowPanel } = await import('./TransactionRowSheet.client');
    openRowSheet(el('row-t2'));

    el('list').innerHTML = rowHtml('t2', 'Bread (edited)') + rowHtml('t3', 'Eggs');
    syncRowPanel();
    expect(el('panel').hidden).toBe(false);
    expect(el('title').textContent).toBe('Bread (edited)');
    expect(el('row-t2').getAttribute('aria-expanded')).toBe('true');

    // Deleted from the panel: focus goes to the row that took its place
    el('panel').focus();
    el('list').innerHTML = rowHtml('t3', 'Eggs');
    syncRowPanel();
    expect(el('panel').hidden).toBe(true);
    expect(document.activeElement).toBe(el('row-t3'));
  });

  it('marks rows as disclosures of the panel from lg and as dialog openers below it', async () => {
    const { initRowPanel, openRowSheet, syncRowDisclosure } =
      await import('./TransactionRowSheet.client');
    initRowPanel();
    const row = el('row-t1');
    expect(row.hasAttribute('aria-haspopup')).toBe(false);
    expect(row.getAttribute('aria-controls')).toBe('panel');
    expect(row.getAttribute('aria-expanded')).toBe('false');

    openRowSheet(row);
    expect(row.getAttribute('aria-expanded')).toBe('true');
    expect(el('row-t2').getAttribute('aria-expanded')).toBe('false');

    // Crossing below lg closes the panel and hands the rows back to the modal sheet
    setWide(false);
    expect(el('panel').hidden).toBe(true);
    for (const id of ['row-t1', 'row-t2', 'row-t3']) {
      expect(el(id).getAttribute('aria-haspopup')).toBe('dialog');
      expect(el(id).hasAttribute('aria-controls')).toBe(false);
      expect(el(id).hasAttribute('aria-expanded')).toBe(false);
    }

    // Back at lg, and rows fetched by a list reload get the same treatment
    setWide(true);
    expect(row.getAttribute('aria-controls')).toBe('panel');
    el('list').innerHTML = rowHtml('t4', 'Tea');
    syncRowDisclosure();
    expect(el('row-t4').hasAttribute('aria-haspopup')).toBe(false);
    expect(el('row-t4').getAttribute('aria-expanded')).toBe('false');

    // The dashboard and drill-downs have no panel host, so their rows keep aria-haspopup
    document.body.insertAdjacentHTML('beforeend', `<div id="dash">${rowHtml('d1', 'Rent')}</div>`);
    syncRowDisclosure();
    expect(el('row-d1').getAttribute('aria-haspopup')).toBe('dialog');
    expect(el('row-d1').hasAttribute('aria-controls')).toBe(false);
  });
});
