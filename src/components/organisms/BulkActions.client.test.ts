import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { mockModuleForFile } from '@/lib/test-helpers/mock-module';
import * as realApi from '@/lib/api/transactionsApiClient';
import { clearSelection, selectAll } from '@/lib/stores/transactionSelectionStore';

type Globals = Record<string, unknown>;

const GLOBAL_KEYS = ['window', 'document', 'HTMLElement', 'requestAnimationFrame'];
const bulkTransactionAction = mock(async () => ({ updated: 2, failed: 0 }));

mockModuleForFile('@/lib/api/transactionsApiClient', realApi, () => ({ bulkTransactionAction }));

const { initBulkDeleteConfirmation, setSelectMode } = await import('./BulkActions.client');

describe('bulk delete', () => {
  let saved: Globals;
  let win: Window;
  let controller: AbortController;

  beforeEach(() => {
    saved = Object.fromEntries(GLOBAL_KEYS.map((key) => [key, (globalThis as Globals)[key]]));
    win = new Window({ url: 'http://localhost/transactions' });
    Object.assign(globalThis as Globals, {
      window: win,
      document: win.document,
      HTMLElement: win.HTMLElement,
      requestAnimationFrame: () => 0,
    });
    win.document.body.innerHTML = `
      <div data-bulk-scope data-select-mode="false">
        <input type="checkbox" data-bulk-select-all />
        <input type="checkbox" data-bulk-select="a" />
        <input type="checkbox" data-bulk-select="b" />
      </div>
      <dialog id="bulk-delete-dialog">
        <p data-confirm-error hidden></p>
        <button type="button" data-confirm-action>Delete</button>
      </dialog>`;
    bulkTransactionAction.mockClear();
    controller = new AbortController();
    initBulkDeleteConfirmation(controller.signal);
    setSelectMode(true, { focusSelectAll: false });
    selectAll(['a', 'b']);
  });

  afterEach(() => {
    controller.abort();
    clearSelection();
    win.close();
    for (const key of GLOBAL_KEYS) (globalThis as Globals)[key] = saved[key];
  });

  const scope = () => win.document.querySelector('[data-bulk-scope]') as unknown as HTMLElement;
  const confirmDelete = async () => {
    (win.document.querySelector('[data-confirm-action]') as unknown as HTMLElement).click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  };

  it('leaves select mode once rows are deleted, so rows open the sheet again', async () => {
    await confirmDelete();

    expect(bulkTransactionAction).toHaveBeenCalledWith({ action: 'delete', ids: ['a', 'b'] });
    expect(scope().dataset.selectMode).toBe('false');
  });

  it('stays in select mode when nothing was deleted', async () => {
    bulkTransactionAction.mockResolvedValueOnce({ updated: 0, failed: 2 });

    await confirmDelete();

    expect(scope().dataset.selectMode).toBe('true');
  });
});
