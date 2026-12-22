/**
 * A transaction row's Edit, Duplicate and Delete, wherever a list of them lives: the Transactions
 * page and an account's ledger. Delete asks in `#delete-dialog` (TransactionDeleteDialog); a full
 * swipe deletes with Undo. The page says how to refresh once a delete goes through.
 */

import { deleteTransaction } from '@/lib/api/transactionsApiClient';
import { formatCurrency } from '@/lib/formatting/currency-client';
import { addToast } from '@/lib/stores/toastStore';
import type { ExchangeFormData, TransactionFormData } from '@/lib/types/transaction';
import type { DeleteDetails } from '@/lib/utils/transaction-row';
import {
  clearConfirmError,
  closeConfirmationModal,
  setConfirmLoading,
  showConfirmError,
} from '@/components/molecules/ConfirmationModal.client';
import { closeRowPanelFor } from '@/components/molecules/TransactionRowPanel.client';
import { rowDataForAction } from '@/components/molecules/TransactionRowSheet.client';
import { initSwipeDelete } from './TransactionSwipeDelete.client';

export interface TransactionRowActionsPage {
  /** A delete from the dialog went through; refresh what the page shows. */
  onDeleted: (transactionId: string) => void | Promise<void>;
  /** A swiped-away row's DELETE settled; `error` is null when it went through. */
  onSwipeSettled: (transactionId: string, error: unknown) => void;
  announce: (message: string) => void;
}

let page: TransactionRowActionsPage | null = null;

/**
 * Validate transaction payload for edit modal hydration.
 */
function isTransactionFormData(value: unknown): value is TransactionFormData {
  if (!value || typeof value !== 'object') return false;

  const parsedValue = value as Partial<TransactionFormData>;
  return (
    typeof parsedValue.id === 'string' &&
    (parsedValue.type === 'expense' || parsedValue.type === 'income') &&
    typeof parsedValue.title === 'string' &&
    typeof parsedValue.amount === 'string' &&
    typeof parsedValue.currency === 'string' &&
    typeof parsedValue.category_id === 'string' &&
    typeof parsedValue.account_id === 'string' &&
    typeof parsedValue.transaction_date === 'string'
  );
}

function isExchangeFormData(value: unknown): value is ExchangeFormData {
  if (!value || typeof value !== 'object') return false;
  const data = value as Partial<ExchangeFormData>;
  return (
    data.type === 'transfer' &&
    [
      data.id,
      data.amount,
      data.currency,
      data.to_amount,
      data.to_currency,
      data.account_id,
      data.to_account_id,
    ].every((field) => typeof field === 'string' && field.length > 0)
  );
}

async function handleDelete(transactionId: string, details: DeleteDetails): Promise<void> {
  const dialog = document.getElementById('delete-dialog') as HTMLDialogElement | null;
  const deleteDetails = document.getElementById('delete-dialog-details') as HTMLElement | null;
  const deleteError = dialog?.querySelector('[data-confirm-error]') as HTMLElement | null;
  const confirmBtn = dialog?.querySelector('[data-confirm-action]') as HTMLButtonElement | null;

  if (!dialog || !confirmBtn) return;

  // Store transaction ID on the button to prevent race conditions
  confirmBtn.setAttribute('data-pending-delete-id', transactionId);

  if (deleteDetails) {
    const description = details.description;
    const formattedAmount = formatCurrency(
      Number.parseFloat(details.amount),
      details.currency || 'IDR'
    );
    const date = new Date(details.transaction_date).toLocaleDateString();

    deleteDetails.innerHTML = '';
    const list = document.createElement('dl');
    list.className = 'grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm';

    const items = [
      { label: 'Description:', value: description },
      { label: 'Amount:', value: formattedAmount },
      { label: 'Date:', value: date },
    ];

    items.forEach(({ label, value }) => {
      const dt = document.createElement('dt');
      dt.className = 'font-semibold text-ink/60';
      dt.textContent = label;
      const dd = document.createElement('dd');
      dd.className = 'font-medium';
      dd.textContent = value;
      list.append(dt, dd);
    });

    deleteDetails.appendChild(list);
    deleteDetails.classList.remove('hidden');
  }

  clearConfirmError(deleteError);

  dialog.showModal();
}

/**
 * Open edit transaction via the drawer; `duplicate` prefills it for a new entry instead.
 */
function openEditDrawer(data: TransactionFormData, duplicate = false): void {
  document.dispatchEvent(
    new CustomEvent('edit-transaction-drawer', { detail: { ...data, duplicate } })
  );
}

async function executeDelete(confirmBtn: HTMLButtonElement): Promise<void> {
  const dialog = document.getElementById('delete-dialog') as HTMLDialogElement | null;
  const deleteError = dialog?.querySelector('[data-confirm-error]') as HTMLElement | null;

  // Get transaction ID from button attribute (prevents race conditions)
  const transactionId = confirmBtn.getAttribute('data-pending-delete-id');
  if (!transactionId || !dialog) return;

  try {
    setConfirmLoading(confirmBtn, true);

    await deleteTransaction(transactionId);

    closeConfirmationModal(dialog);
    // Before the reload: if it fails, the panel must not keep offering the deleted row
    closeRowPanelFor(transactionId);

    addToast('Transaction deleted successfully', 'success');

    // The page refreshes what it shows; Transactions re-renders the list with the row struck through
    await page?.onDeleted(transactionId);
  } catch (error) {
    showConfirmError(
      deleteError,
      error instanceof Error ? error.message : 'Failed to delete transaction'
    );
  } finally {
    setConfirmLoading(confirmBtn, false);
    confirmBtn.removeAttribute('data-pending-delete-id');
  }
}

export function initTransactionRowActions(
  signal: AbortSignal,
  rowActionsPage: TransactionRowActionsPage
): void {
  page = rowActionsPage;
  signal.addEventListener('abort', () => {
    if (page === rowActionsPage) page = null;
  });

  // Delete buttons (use event delegation for dynamically rendered rows)
  document.addEventListener(
    'click',
    (e) => {
      const target = e.target as HTMLElement;

      const editBtn =
        target.closest('[data-edit-transaction]') ?? target.closest('[data-duplicate-transaction]');
      if (editBtn) {
        e.preventDefault();
        const isDuplicate = editBtn.hasAttribute('data-duplicate-transaction');
        const payload = rowDataForAction(editBtn)?.editPayload;
        if (!isDuplicate && isExchangeFormData(payload)) {
          document.dispatchEvent(new CustomEvent('edit-exchange-drawer', { detail: payload }));
          return;
        }
        if (!isTransactionFormData(payload)) {
          console.error('Invalid transaction payload:', payload);
          addToast('Failed to load transaction details', 'error');
          return;
        }
        openEditDrawer(payload, isDuplicate);
        return;
      }

      const deleteBtn = target.closest('[data-delete-transaction]');
      if (deleteBtn) {
        e.preventDefault();
        const transactionId = deleteBtn.getAttribute('data-delete-transaction');
        const details = rowDataForAction(deleteBtn)?.deleteDetails;
        if (transactionId && details) handleDelete(transactionId, details);
        return;
      }

      // History toggle handled by TransactionHistory.client.ts (shared, global)
    },
    { signal }
  );

  const deleteDialog = document.getElementById('delete-dialog') as HTMLDialogElement | null;
  const confirmDeleteBtn = deleteDialog?.querySelector(
    '[data-confirm-action]'
  ) as HTMLButtonElement | null;
  if (confirmDeleteBtn) {
    confirmDeleteBtn.addEventListener(
      'click',
      () => {
        executeDelete(confirmDeleteBtn);
      },
      { signal }
    );
  }

  const cancelDeleteBtn = deleteDialog?.querySelector(
    '[data-confirm-cancel]'
  ) as HTMLButtonElement | null;
  cancelDeleteBtn?.addEventListener(
    'click',
    () => {
      clearConfirmError(deleteDialog?.querySelector('[data-confirm-error]') as HTMLElement | null);
      closeConfirmationModal(deleteDialog);
    },
    { signal }
  );

  initSwipeDelete(signal, {
    onSettled: rowActionsPage.onSwipeSettled,
    announce: rowActionsPage.announce,
  });
}
