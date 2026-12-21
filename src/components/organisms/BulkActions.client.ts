/**
 * Bulk Actions Client Controller
 *
 * Handles selection UI, select-all behavior, action bar visibility, and bulk API actions.
 */

import {
  selectedTransactionIds,
  selectedCount,
  hasSelection,
  toggleSelection,
  selectAll,
  clearSelection,
  getSelectedIds,
} from '@/lib/stores/transactionSelectionStore';
import { bulkTransactionAction } from '@/lib/api/transactionsApiClient';
import { transactionFiltersStore } from '@/lib/stores/transactionFiltersStore';
import { addToast } from '@/lib/stores/toastStore';
import {
  closeOpenRowPanel,
  syncRowDisclosure,
} from '@/components/molecules/TransactionRowPanel.client';
import {
  clearConfirmError,
  closeConfirmationModal,
  setConfirmLoading,
  showConfirmError,
} from '@/components/molecules/ConfirmationModal.client';

type BulkActionType = 'update_category' | 'update_account' | 'delete';

interface BulkActionRequest {
  action: BulkActionType;
  ids: string[];
  payload?: { category_id?: string; account_id?: string };
}

let onBulkActionComplete: (() => Promise<void>) | null = null;

/**
 * Register callback called after successful bulk actions.
 */
export function setOnBulkActionComplete(callback: () => Promise<void>): void {
  onBulkActionComplete = callback;
}

/**
 * Row checkboxes show only in select mode or under the pointer (CSS on [data-bulk-scope]).
 * Leaving it drops the selection, so no hidden rows stay selected.
 */
export function setSelectMode(on: boolean, options: { focusSelectAll?: boolean } = {}): void {
  const scope = document.querySelector<HTMLElement>('[data-bulk-scope]');
  if (!scope) return;
  scope.dataset.selectMode = String(on);
  syncRowPressed(scope, on);
  syncRowDisclosure();
  document.querySelectorAll('[data-select-mode-label]').forEach((label) => {
    label.textContent = on ? 'Done selecting' : 'Select transactions';
  });
  if (!on) {
    clearSelection();
    syncCheckboxUI();
    return;
  }
  // In select mode a row toggles its checkbox, so a docked panel would describe a stale row
  closeOpenRowPanel();
  // A long press on a row keeps the page where it is; the select-all box sits at the top.
  if (options.focusSelectAll === false) return;
  // After the menu that started select mode has closed and returned focus to its trigger.
  requestAnimationFrame(() => {
    scope.querySelector<HTMLInputElement>('[data-bulk-select-all]')?.focus();
  });
}

/**
 * Initialize bulk selection/action listeners.
 */
export function initBulkActions(signal: AbortSignal): void {
  document.addEventListener(
    'change',
    (event) => {
      const target = event.target as HTMLElement;
      if (!(target instanceof HTMLInputElement)) return;

      if (target.matches('[data-bulk-select]')) {
        const id = target.getAttribute('data-bulk-select');
        if (id) {
          toggleSelection(id);
          // A box ticked from a hovered row starts select mode, as a long press does on phones
          const scope = target.closest<HTMLElement>('[data-bulk-scope]');
          if (scope && scope.dataset.selectMode !== 'true') {
            setSelectMode(true, { focusSelectAll: false });
          }
          syncCheckboxUI();
        }
        return;
      }

      if (target.matches('[data-bulk-select-all]')) {
        if (target.checked) {
          const allIds = selectableCheckboxes()
            .map((checkbox) => checkbox.getAttribute('data-bulk-select'))
            .filter((id): id is string => Boolean(id));
          selectAll(Array.from(new Set(allIds)));
        } else {
          clearSelection();
        }
        syncCheckboxUI();
      }
    },
    { signal }
  );

  document.addEventListener(
    'click',
    (event) => {
      const target = event.target as HTMLElement;

      if (target.closest('[data-select-mode-done]')) {
        setSelectMode(false);
        return;
      }

      if (target.closest('[data-select-mode-toggle]')) {
        const scope = document.querySelector<HTMLElement>('[data-bulk-scope]');
        setSelectMode(scope?.dataset.selectMode !== 'true');
        return;
      }

      if (target.closest('[data-bulk-clear]')) {
        clearSelection();
        syncCheckboxUI();
        return;
      }

      const actionButton = target.closest('[data-bulk-action]') as HTMLElement | null;
      if (!actionButton) return;

      const action = actionButton.getAttribute('data-bulk-action') as BulkActionType | null;
      const value = actionButton.getAttribute('data-bulk-value');
      if (!action) return;
      void handleBulkAction(action, value);
    },
    { signal }
  );

  const unsubscribeSelection = hasSelection.subscribe((selected) => {
    const actionBar = document.getElementById('bulk-action-bar');
    if (actionBar) {
      actionBar.classList.toggle('hidden', !selected);
    }
  });

  const unsubscribeCount = selectedCount.subscribe((count) => {
    const selectedCountElement = document.querySelector('[data-bulk-selected-count]');
    if (selectedCountElement) {
      selectedCountElement.textContent = `${count} selected`;
    }

    const selectAllCountElement = document.querySelector('[data-bulk-select-count]');
    if (selectAllCountElement) {
      selectAllCountElement.textContent = count > 0 ? `${count} selected` : 'Select all';
    }
  });

  const unsubscribeAccountChoices = transactionFiltersStore.subscribe(({ type }) => {
    document
      .querySelectorAll<HTMLButtonElement>('[data-bulk-account-list] [data-entry-types]')
      .forEach((button) => {
        button.hidden = !(button.dataset.entryTypes ?? '').split(' ').includes(type);
      });
  });

  signal.addEventListener('abort', () => {
    unsubscribeSelection();
    unsubscribeCount();
    unsubscribeAccountChoices();
    clearSelection();
  });

  syncCheckboxUI();
}

/**
 * Initialize bulk delete confirmation behavior.
 */
export function initBulkDeleteConfirmation(signal: AbortSignal): void {
  const dialog = document.getElementById('bulk-delete-dialog') as HTMLDialogElement | null;
  if (!dialog) return;

  const confirmButton = dialog.querySelector('[data-confirm-action]') as HTMLButtonElement | null;
  const cancelButton = dialog.querySelector('[data-confirm-cancel]') as HTMLButtonElement | null;
  const errorElement = dialog.querySelector('[data-confirm-error]') as HTMLElement | null;

  confirmButton?.addEventListener(
    'click',
    async () => {
      const ids = getSelectedIds();
      if (ids.length === 0) return;

      setConfirmLoading(confirmButton, true);
      clearConfirmError(errorElement);

      try {
        await executeBulkAction({ action: 'delete', ids });
        closeConfirmationModal(dialog);
      } catch (error) {
        showConfirmError(
          errorElement,
          error instanceof Error ? error.message : 'Failed to delete transactions'
        );
      } finally {
        setConfirmLoading(confirmButton, false);
      }
    },
    { signal }
  );

  cancelButton?.addEventListener(
    'click',
    () => {
      clearConfirmError(errorElement);
      closeConfirmationModal(dialog);
    },
    { signal }
  );
}

/** Row checkboxes, minus rows hidden while a swipe delete waits for Undo. */
function selectableCheckboxes(): HTMLInputElement[] {
  return Array.from(document.querySelectorAll<HTMLInputElement>('[data-bulk-select]')).filter(
    (checkbox) => !checkbox.closest('[data-pending-delete]')
  );
}

/** In select mode a row button toggles its row, so it reports pressed like a toggle. */
function syncRowPressed(scope: HTMLElement, on: boolean): void {
  const selected = selectedTransactionIds.get();
  scope.querySelectorAll<HTMLElement>('[data-transaction-card]').forEach((card) => {
    const button = card.querySelector('[data-row-open]');
    if (!button) return;
    if (!on) {
      button.removeAttribute('aria-pressed');
      return;
    }
    const id = card.dataset.transactionId;
    button.setAttribute('aria-pressed', String(Boolean(id && selected.has(id))));
  });
}

/**
 * Sync checkbox UI state with current store selection.
 */
export function syncCheckboxUI(): void {
  const selected = selectedTransactionIds.get();
  const checkboxes = selectableCheckboxes();

  checkboxes.forEach((checkbox) => {
    const id = checkbox.getAttribute('data-bulk-select');
    checkbox.checked = Boolean(id && selected.has(id));
  });

  const scope = document.querySelector<HTMLElement>('[data-bulk-scope]');
  if (scope) syncRowPressed(scope, scope.dataset.selectMode === 'true');

  const selectAllCheckbox = document.querySelector<HTMLInputElement>('[data-bulk-select-all]');
  if (!selectAllCheckbox) return;

  const uniqueIds = Array.from(
    new Set(
      checkboxes
        .map((checkbox) => checkbox.getAttribute('data-bulk-select'))
        .filter((id): id is string => Boolean(id))
    )
  );

  if (uniqueIds.length === 0) {
    selectAllCheckbox.checked = false;
    selectAllCheckbox.indeterminate = false;
    return;
  }

  const selectedUniqueCount = uniqueIds.filter((id) => selected.has(id)).length;
  const allChecked = selectedUniqueCount === uniqueIds.length;
  const someChecked = selectedUniqueCount > 0 && !allChecked;

  selectAllCheckbox.checked = allChecked;
  selectAllCheckbox.indeterminate = someChecked;
}

async function handleBulkAction(action: BulkActionType, value: string | null): Promise<void> {
  const ids = getSelectedIds();
  if (ids.length === 0) return;

  if (action === 'delete') {
    showBulkDeleteConfirmation(ids.length);
    return;
  }

  try {
    if (action === 'update_category' && value) {
      await executeBulkAction({
        action: 'update_category',
        ids,
        payload: { category_id: value },
      });
      return;
    }

    if (action === 'update_account' && value) {
      await executeBulkAction({
        action: 'update_account',
        ids,
        payload: { account_id: value },
      });
    }
  } catch {
    // executeBulkAction already handles toast notification.
  }
}

function showBulkDeleteConfirmation(count: number): void {
  const dialog = document.getElementById('bulk-delete-dialog') as HTMLDialogElement | null;
  if (!dialog) return;

  const details = document.getElementById('bulk-delete-dialog-details');
  if (details) {
    details.textContent = `Are you sure you want to delete ${count} transaction${count !== 1 ? 's' : ''}? This action cannot be undone.`;
  }

  const errorElement = dialog.querySelector('[data-confirm-error]') as HTMLElement | null;
  clearConfirmError(errorElement);
  dialog.showModal();
}

async function executeBulkAction(payload: BulkActionRequest): Promise<void> {
  try {
    const result = await bulkTransactionAction(payload);

    const actionLabel =
      payload.action === 'delete'
        ? 'deleted'
        : payload.action === 'update_category'
          ? 'recategorized'
          : 'updated';

    if (result.failed === 0) {
      addToast(
        `${result.updated} transaction${result.updated === 1 ? '' : 's'} ${actionLabel}`,
        'success'
      );
    } else {
      addToast(
        `${result.updated} ${actionLabel}, ${result.failed} failed`,
        result.updated > 0 ? 'warning' : 'error'
      );
    }

    // The selection is gone, so rows go back to opening the sheet
    if (payload.action === 'delete' && result.updated > 0) setSelectMode(false);
    clearSelection();
    syncCheckboxUI();

    if (onBulkActionComplete) {
      await onBulkActionComplete();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Bulk operation failed';
    addToast(message, 'error');
    throw error instanceof Error ? error : new Error(message);
  }
}
