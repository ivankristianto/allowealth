import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { mockModuleForFile } from '@/lib/test-helpers/mock-module';
import * as realApi from '@/lib/api/transactionsApiClient';

const deleteTransaction = mock(async () => undefined);
mockModuleForFile('@/lib/api/transactionsApiClient', realApi, () => ({ deleteTransaction }));

const sheet = {
  id: 'tx-1',
  title: 'Lunch',
  canChange: true,
  editPayload: {
    id: 'tx-1',
    type: 'expense',
    title: 'Lunch',
    amount: '25000',
    currency: 'IDR',
    category_id: 'c1',
    account_id: 'a1',
    transaction_date: '2026-12-10',
  },
  deleteDetails: {
    description: 'Lunch',
    amount: '25000',
    currency: 'IDR',
    transaction_date: '2026-12-10',
  },
};

describe('shared transaction row actions', () => {
  const keys = [
    'window',
    'document',
    'Element',
    'HTMLElement',
    'HTMLDialogElement',
    'CustomEvent',
    'CSS',
  ];
  const saved: Record<string, unknown> = {};
  let testWindow: Window;
  let controller: AbortController;

  beforeEach(() => {
    for (const key of keys) saved[key] = (globalThis as Record<string, unknown>)[key];
    testWindow = new Window({ url: 'http://localhost/accounts/a1' });
    Object.assign(globalThis, {
      window: testWindow,
      document: testWindow.document,
      Element: testWindow.Element,
      HTMLElement: testWindow.HTMLElement,
      HTMLDialogElement: testWindow.HTMLDialogElement,
      CustomEvent: testWindow.CustomEvent,
      CSS: { escape: (value: string) => value },
    });
    const json = JSON.stringify(sheet).replaceAll('"', '&quot;');
    testWindow.document.body.innerHTML = `
      <div id="transaction-list">
        <article data-transaction-card data-transaction-id="tx-1">
          <button data-row-open data-row-sheet="${json}">Lunch</button>
          <button id="edit" data-edit-transaction="tx-1">Edit</button>
          <button id="delete" data-delete-transaction="tx-1">Delete</button>
        </article>
      </div>
      <dialog id="delete-dialog">
        <div id="delete-dialog-details" class="hidden"></div>
        <p data-confirm-error class="hidden"></p>
        <button data-confirm-cancel>Cancel</button>
        <button data-confirm-action>Delete</button>
      </dialog>`;
    controller = new AbortController();
    deleteTransaction.mockClear();
  });

  afterEach(() => {
    controller.abort();
    testWindow.happyDOM.abort();
    Object.assign(globalThis, saved);
  });

  it('opens the edit drawer with the row payload', async () => {
    const { initTransactionRowActions } = await import('./TransactionRowActions.client');
    initTransactionRowActions(controller.signal, {
      onDeleted: () => {},
      onSwipeSettled: () => {},
      announce: () => {},
    });
    const opened: unknown[] = [];
    document.addEventListener('edit-transaction-drawer', (event) =>
      opened.push((event as CustomEvent).detail)
    );
    (document.getElementById('edit') as HTMLElement).click();
    expect(opened).toEqual([{ ...sheet.editPayload, duplicate: false }]);
  });

  it('asks before deleting, then deletes and tells the page', async () => {
    const { initTransactionRowActions } = await import('./TransactionRowActions.client');
    const deleted: string[] = [];
    initTransactionRowActions(controller.signal, {
      onDeleted: (id) => {
        deleted.push(id);
      },
      onSwipeSettled: () => {},
      announce: () => {},
    });
    const dialog = document.getElementById('delete-dialog') as HTMLDialogElement;
    (document.getElementById('delete') as HTMLElement).click();
    await Promise.resolve();
    expect(dialog.open).toBe(true);
    expect(document.getElementById('delete-dialog-details')?.textContent).toContain('Lunch');

    (dialog.querySelector('[data-confirm-action]') as HTMLElement).click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(deleteTransaction).toHaveBeenCalledWith('tx-1');
    expect(dialog.open).toBe(false);
    expect(deleted).toEqual(['tx-1']);
  });
});
