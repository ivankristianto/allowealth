import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import type { RowSheetData } from '@/lib/utils/transaction-row';

const sheetData: RowSheetData = {
  id: 't1',
  title: 'Milk',
  signedAmount: '−18.500',
  isIncome: false,
  date: 'Fri, 4 Dec 2026',
  category: 'Groceries',
  account: 'Cash',
  addedBy: '',
  isRecurring: false,
  hasHistory: false,
  canChange: true,
  convertToRecurringHref: '/recurring?convert=1',
  transferFrom: '',
  transferTo: '',
  amountSent: '',
  amountReceived: '',
  exchangeRate: '',
  editPayload: {
    id: 't1',
    type: 'expense',
    title: 'Milk',
    amount: '18500',
    currency: 'IDR',
    category_id: 'c1',
    account_id: 'a1',
    transaction_date: '2026-12-04',
  },
  deleteDetails: {
    description: 'Milk',
    amount: '18500',
    currency: 'IDR',
    transaction_date: '2026-12-04',
  },
};

describe('phone row tap and sheet', () => {
  let testWindow: Window;
  let originals: Record<string, unknown>;

  beforeEach(() => {
    originals = {
      window: globalThis.window,
      document: globalThis.document,
      Element: globalThis.Element,
    };
    testWindow = new Window({ url: 'http://localhost/' });
    Object.assign(globalThis, {
      window: testWindow,
      document: testWindow.document,
      Element: testWindow.Element,
    });
    document.body.innerHTML = `
      <div id="scope">
        <article data-transaction-card data-transaction-id="t1">
          <div data-swipe-row>
            <div data-swipe-content>
              <label><input type="checkbox" data-bulk-select="t1" /></label>
              <button id="row" data-row-open>
                <span id="icon" data-row-icon><svg></svg></span>
                <span id="text">Milk</span>
              </button>
              <button id="row-delete" data-delete-transaction="t1">Delete</button>
            </div>
          </div>
        </article>
      </div>
      <dialog id="transaction-row-sheet" data-row-sheet data-row-details>
        <div data-sheet-icon></div>
        <h2 id="sheet-title" data-sheet-field="title"></h2>
        <p data-sheet-field="amount"></p>
        <dl>
          <div data-sheet-row="date"><dd data-sheet-field="date"></dd></div>
          <div data-sheet-row="addedBy"><dd data-sheet-field="addedBy"></dd></div>
        </dl>
        <div data-sheet-changes>
          <button id="edit" data-sheet-action data-sheet-edit>Edit</button>
          <button id="dup" data-sheet-action data-sheet-duplicate>Duplicate</button>
          <button id="del" data-sheet-action data-sheet-delete>Delete</button>
        </div>
        <button id="history" data-sheet-action data-sheet-history>History</button>
        <li data-sheet-row="convert"><a id="convert" data-sheet-convert href="#">Convert</a></li>
      </dialog>`;
    document.getElementById('row')?.setAttribute('data-row-sheet', JSON.stringify(sheetData));
    // happy-dom lays nothing out; treat every element as rendered.
    testWindow.HTMLElement.prototype.getClientRects = function () {
      return [{}] as never;
    };
  });

  afterEach(() => {
    testWindow.close();
    Object.assign(globalThis, originals);
  });

  const el = (id: string) => document.getElementById(id) as unknown as HTMLElement;

  it('opens the sheet for a tap anywhere on the row button', async () => {
    const { rowTapAction } = await import('./TransactionRowTap.client');
    expect(rowTapAction(el('text'))).toEqual({ kind: 'sheet', trigger: el('row') });
    expect(rowTapAction(document.querySelector('input') as unknown as Element)).toBeNull();
  });

  it('toggles the checkbox instead in select mode', async () => {
    const { rowTapAction } = await import('./TransactionRowTap.client');
    el('scope').setAttribute('data-select-mode', 'true');
    expect(rowTapAction(el('text'))).toEqual({
      kind: 'select',
      checkbox: document.querySelector('input') as unknown as HTMLInputElement,
    });
  });

  it('fills the sheet from the row and wires the existing edit and delete flows', async () => {
    const { openRowSheet, rowDataForAction } = await import('./TransactionRowSheet.client');
    const sheet = el('transaction-row-sheet') as unknown as HTMLDialogElement;
    let opened = 0;
    sheet.showModal = () => {
      opened += 1;
      sheet.setAttribute('open', '');
    };

    openRowSheet(el('row'));
    expect(opened).toBe(1);
    expect(document.activeElement).toBe(el('row'));
    expect(el('sheet-title').textContent).toBe('Milk');
    expect(sheet.querySelector('[data-sheet-icon] svg')).not.toBeNull();
    expect(
      (sheet.querySelector('[data-sheet-row="addedBy"]') as unknown as HTMLElement).hidden
    ).toBe(true);
    expect(el('edit').getAttribute('data-edit-transaction')).toBe('t1');
    expect(el('del').getAttribute('aria-label')).toBe('Delete transaction: Milk');
    // The actions read the row's one copy of its data, not a payload of their own
    expect(rowDataForAction(el('dup'))?.editPayload).toEqual(sheetData.editPayload);
    expect(rowDataForAction(el('del'))?.deleteDetails).toEqual(sheetData.deleteDetails);
    expect((el('history') as unknown as HTMLButtonElement).disabled).toBe(true);
    expect(el('convert').getAttribute('href')).toBe('/recurring?convert=1');

    openRowSheet(el('row'));
    expect(opened).toBe(1);
  });

  it("gives an action inside the row that row's data", async () => {
    const { rowDataForAction } = await import('./TransactionRowSheet.client');
    expect(rowDataForAction(el('row-delete'))?.deleteDetails).toEqual(sheetData.deleteDetails);
  });

  it('hides the change actions on a read-only list', async () => {
    const { fillRowSheet } = await import('./TransactionRowSheet.client');
    const sheet = el('transaction-row-sheet');
    fillRowSheet(sheet, el('row'), { ...sheetData, canChange: false });
    expect((sheet.querySelector('[data-sheet-changes]') as unknown as HTMLElement).hidden).toBe(
      true
    );
    expect(el('del').hasAttribute('data-delete-transaction')).toBe(false);
    expect(
      (sheet.querySelector('[data-sheet-row="convert"]') as unknown as HTMLElement).hidden
    ).toBe(true);
  });

  it('opens the sheet for a keyboard Enter right after a tap closed a menu', async () => {
    const { initTransactionRowTap } = await import('./TransactionRowTap.client');
    initTransactionRowTap();
    const sheet = el('transaction-row-sheet') as unknown as HTMLDialogElement;
    let opened = 0;
    sheet.showModal = () => {
      opened += 1;
    };
    // A popover was open when the last pointer went down, so that tap only closed it
    const realQuery = document.querySelector.bind(document);
    document.querySelector = ((selector: string) =>
      selector === ':popover-open' ? document.body : realQuery(selector)) as never;
    document.dispatchEvent(new testWindow.Event('pointerdown', { bubbles: true }) as never);
    document.querySelector = realQuery;

    el('row').dispatchEvent(
      new testWindow.MouseEvent('click', { bubbles: true, detail: 1 }) as never
    );
    expect(opened).toBe(0);
    el('row').dispatchEvent(
      new testWindow.MouseEvent('click', { bubbles: true, detail: 0 }) as never
    );
    expect(opened).toBe(1);
  });

  it('closes the sheet when an action is chosen', async () => {
    const { closeSheetForAction } = await import('./TransactionRowTap.client');
    const sheet = el('transaction-row-sheet') as unknown as HTMLDialogElement;
    let closed = 0;
    sheet.close = () => {
      closed += 1;
    };

    closeSheetForAction(el('sheet-title'));
    expect(closed).toBe(0);
    closeSheetForAction(el('edit'));
    expect(closed).toBe(1);
  });
});
