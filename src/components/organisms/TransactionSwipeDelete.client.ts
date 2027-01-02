/**
 * The Transactions list's full-swipe delete with Undo, and long press into select mode.
 * Pending deletes live at module scope so they outlive a soft navigation away and back.
 */

import { deleteTransaction } from '@/lib/api/transactionsApiClient';
import { addToast, removeToast } from '@/lib/stores/toastStore';
import { createPendingDeletes } from '@/lib/stores/pendingDeletesStore';
import {
  closeSwipeRow,
  LONG_PRESS_EVENT,
  SWIPE_DELETE_EVENT,
} from '@/components/molecules/TransactionSwipe.client';
import { rowDataForAction } from '@/components/molecules/TransactionRowSheet.client';
import { syncRowPanel } from '@/components/molecules/TransactionRowPanel.client';
import { setSelectMode } from './BulkActions.client';
import { animateRowCollapse } from './TransactionsRenderer.client';

// A full swipe hides the row and waits this long for Undo before the DELETE goes out.
const UNDO_DELETE_MS = 6000;
const undoToastIds = new Map<string, string>();
const pendingTitles = new Map<string, string>();

export interface SwipeDeletePage {
  /** After a DELETE settles while the page is open; `error` is null when it went through. */
  onSettled: (transactionId: string, error: unknown) => void;
  announce: (message: string) => void;
}

// The open Transactions page, if any; a delete flushed on the way out settles without one
let page: SwipeDeletePage | null = null;

function dropUndoToast(transactionId: string): void {
  const toastId = undoToastIds.get(transactionId);
  if (toastId) removeToast(toastId, { animate: true });
  undoToastIds.delete(transactionId);
}

const pendingDeletes = createPendingDeletes({
  delayMs: UNDO_DELETE_MS,
  // Gone the moment the request is: an Undo toast left in the store would come back, still
  // live, on the next page or when the tab returns
  onSend: dropUndoToast,
  // keepalive even on the timer path: a reload or closed tab must not abort a sent delete
  commit: (id) => deleteTransaction(id, { keepalive: true }),
  onSettled: (id, { error }) => {
    const title = pendingTitles.get(id) ?? 'the transaction';
    pendingTitles.delete(id);
    // Before the page check, so a delete flushed on the way out still reports its failure
    if (error) {
      restoreSwipedRows(id);
      addToast(`Couldn't delete ${title}. It's back in the list.`, 'error');
    }
    page?.onSettled(id, error);
  },
});

function rowsOf(transactionId: string): HTMLElement[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>(
      `#transaction-list [data-transaction-card][data-transaction-id="${CSS.escape(transactionId)}"]`
    )
  );
}

/** Hides rows still waiting for Undo or with their DELETE in flight, after a reload or on init. */
export function hidePendingDeleteRows(): void {
  for (const id of pendingDeletes.ids.get()) {
    for (const row of rowsOf(id)) row.dataset.pendingDelete = '';
  }
}

function restoreSwipedRows(transactionId: string): void {
  for (const row of rowsOf(transactionId)) {
    delete row.dataset.pendingDelete;
    const swipeRow = row.querySelector<HTMLElement>('[data-swipe-row]');
    if (swipeRow) closeSwipeRow(swipeRow);
  }
}

function undoSwipeDelete(transactionId: string): void {
  undoToastIds.delete(transactionId);
  if (!pendingDeletes.cancel(transactionId)) {
    const title = pendingTitles.get(transactionId) ?? 'The transaction';
    addToast(`Too late to undo. ${title} was already deleted.`, 'warning');
    return;
  }
  pendingTitles.delete(transactionId);
  restoreSwipedRows(transactionId);
  page?.announce('Transaction restored');
}

function deletedRowName(row: HTMLElement): string {
  const transfer = rowDataForAction(row)?.deleteDetails?.transfer;
  if (transfer) return `${transfer.amount} from ${transfer.from} to ${transfer.to}`;
  return row.querySelector('[data-row-title]')?.textContent?.trim() || 'transaction';
}

/** A full swipe: hide the row now, send the DELETE only if Undo isn't chosen in time. */
async function startSwipeDelete(transactionId: string): Promise<void> {
  const rows = rowsOf(transactionId);
  if (rows.length === 0) return;
  const title = deletedRowName(rows[0]);
  pendingTitles.set(transactionId, title);
  pendingDeletes.schedule(transactionId);
  const toastId = addToast(`Deleted ${title}`, 'info', {
    duration: UNDO_DELETE_MS,
    action: { label: 'Undo', onAction: () => undoSwipeDelete(transactionId) },
    // Undo must still work after a pause on the toast, so the DELETE waits with it
    onPauseChange: (paused) =>
      paused ? pendingDeletes.pause(transactionId) : pendingDeletes.resume(transactionId),
  });
  undoToastIds.set(transactionId, toastId);
  await Promise.all(
    rows.map(async (row) => {
      await animateRowCollapse(row);
      // Undo may have come during the animation
      if (pendingDeletes.ids.get().includes(transactionId)) row.dataset.pendingDelete = '';
    })
  );
  // A touch screen at lg can swipe away the row the docked panel shows
  syncRowPanel();
}

/** Sends every DELETE still waiting for Undo; a soft navigation never fires pagehide. */
export function flushSwipeDeletes(): void {
  pendingDeletes.flush();
}

export function swipeDeletesSettled(): Promise<void> {
  return new Promise((resolve) => {
    const stop = pendingDeletes.ids.listen(finishWhenEmpty);
    function finishWhenEmpty(): void {
      if (pendingDeletes.ids.get().length > 0) return;
      stop();
      resolve();
    }
    finishWhenEmpty();
  });
}

/** Binds swipe delete and long press for one Transactions page, until `signal` aborts. */
export function initSwipeDelete(signal: AbortSignal, transactionsPage: SwipeDeletePage): void {
  page = transactionsPage;
  signal.addEventListener('abort', () => {
    if (page === transactionsPage) page = null;
  });
  hidePendingDeleteRows();

  document.addEventListener(
    SWIPE_DELETE_EVENT,
    ((e: CustomEvent<{ id: string }>) => void startSwipeDelete(e.detail.id)) as EventListener,
    { signal }
  );
  document.addEventListener(
    LONG_PRESS_EVENT,
    ((e: CustomEvent<{ checkbox: HTMLInputElement }>) => {
      setSelectMode(true, { focusSelectAll: false });
      if (!e.detail.checkbox.checked) e.detail.checkbox.click();
    }) as EventListener,
    { signal }
  );
  // Deletes waiting for Undo go out before the page can be closed, frozen or left
  window.addEventListener('pagehide', flushSwipeDeletes, { signal });
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.visibilityState === 'hidden') flushSwipeDeletes();
    },
    { signal }
  );
}
