/**
 * Transactions Page Client-Side Orchestrator
 *
 * Initializes client-side interactivity for the transactions page.
 * Follows the ToastContainer pattern - SSR provides initial HTML,
 * client-side takes over for dynamic updates.
 */

import { transactionFiltersStore, initFiltersFromSSR } from '@/lib/stores/transactionFiltersStore';
import {
  transactionsDataStore,
  initializeFromSSR,
  setLoading,
  setError,
  removeTransaction,
  invalidateAllCache,
} from '@/lib/stores/transactionsDataStore';
import { buildTransactionParams, deleteTransaction } from '@/lib/api/transactionsApiClient';
import { createIslandGroup } from '@/lib/islands/island-group.client';
import {
  initBulkActions,
  initBulkDeleteConfirmation,
  setOnBulkActionComplete,
  syncCheckboxUI,
} from './BulkActions.client';
import { formatCurrency } from '@/lib/formatting/currency-client';
import { addToast } from '@/lib/stores/toastStore';
import {
  flushSwipeDeletes,
  hidePendingDeleteRows,
  initSwipeDelete,
} from './TransactionSwipeDelete.client';
import { clearSelection } from '@/lib/stores/transactionSelectionStore';
import {
  clearConfirmError,
  closeConfirmationModal,
  setConfirmLoading,
  showConfirmError,
} from '@/components/molecules/ConfirmationModal.client';
import { renderTransactionListHtml } from './TransactionsRenderer.client';
import { closeRowPanelFor, syncRowPanel } from '@/components/molecules/TransactionRowPanel.client';
import { rowDataForAction } from '@/components/molecules/TransactionRowSheet.client';
import type { DeleteDetails } from '@/lib/utils/transaction-row';
import {
  emptyNarrowingFilters,
  isNarrowingFilterKey,
  NARROWING_FILTER_KEYS,
  narrowingFiltersFrom,
} from '@/lib/utils/transaction-filter-chips';
import { FILTERS_RESET_EVENT, PERIOD_CHANGE_EVENT } from '@/lib/constants/events';
import { setMemberFilterUI, updateFilterBadges } from './TransactionFilterSheet.client';
import { monthNavState } from './transactions-month-nav';
import type { TransactionFormData } from '@/lib/types/transaction';
import { isValidCurrency } from '@/lib/constants/currency';

// Debounce timer for search
let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;
// Pagination was never marked busy during a reload, so it stays clickable.
const islands = createIslandGroup({
  endpoint: '/api/transactions',
  regions: {
    list: { render: renderTransactionListHtml },
    summary: {},
    chips: {},
    pagination: { busy: false },
  },
  currency: () => transactionsDataStore.get().currency,
});
const SEARCH_DEBOUNCE_MS = 300;

// Track initialization to prevent duplicate event listeners
let initialized = false;
let eventController: AbortController | null = null;

// Buffer for events received before initialization completes
const pendingFilterEvents: CustomEvent[] = [];

// Set up global event listener IMMEDIATELY at module load time
// This ensures we catch filterChange events even before initTransactionsPage() runs
window.addEventListener('filterChange', ((e: CustomEvent) => {
  // If not yet initialized, buffer the event
  if (!initialized) {
    pendingFilterEvents.push(e);
    return;
  }

  // Process the event
  processFilterChangeEvent(e);
}) as EventListener);

/**
 * Process a filterChange event
 */
function processFilterChangeEvent(e: CustomEvent): void {
  const { type, value } = e.detail;
  if (type === 'category') {
    handleCategoryFilterChange(value);
  } else if (type === 'category_ids') {
    handleCategoryIdsFilterChange(value as string[]);
  } else if (type === 'account_ids') {
    handleAccountIdsFilterChange(value as string[]);
  } else if (type === 'user_id') {
    handleMemberFilterChange(value as string);
  } else if (type === 'month') {
    handleMonthFilterChange(value);
  }
}

interface SSRData {
  transactions: import('@/lib/types/transaction').TransactionOutput[];
  pagination: import('@/lib/stores/transactionsDataStore').PaginationState;
  summary: import('@/lib/stores/transactionsDataStore').SummaryState;
  filters: {
    type: 'income' | 'expense';
    search: string;
    user_id: string;
    category_id: string;
    category_ids: string[];
    account_id?: string;
    account_ids: string[];
    month: string;
    page: number;
  };
  categories: import('@/lib/stores/transactionsDataStore').Category[];
  availableMonths: import('@/lib/stores/transactionsDataStore').AvailableMonth[];
  currency: Currency;
  currentMonth: string;
}

/**
 * Validate SSR data structure
 */
function isValidSSRData(data: unknown): data is SSRData {
  if (!data || typeof data !== 'object') return false;
  const d = data as Record<string, unknown>;
  return (
    Array.isArray(d.transactions) &&
    d.pagination !== null &&
    typeof d.pagination === 'object' &&
    d.summary !== null &&
    typeof d.summary === 'object' &&
    d.filters !== null &&
    typeof d.filters === 'object' &&
    Array.isArray(d.categories) &&
    Array.isArray(d.availableMonths) &&
    typeof d.currency === 'string' &&
    isValidCurrency(d.currency)
  );
}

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

/**
 * Parse SSR data from the page container
 */
function parseSSRData(): SSRData | null {
  const container = document.getElementById('transactions-page');
  if (!container) return null;

  const ssrDataAttr = container.dataset.ssrData;
  if (!ssrDataAttr) return null;

  try {
    const parsed = JSON.parse(ssrDataAttr);
    if (!isValidSSRData(parsed)) {
      console.error('Invalid SSR data structure');
      addToast('Failed to load page data. Please refresh.', 'error');
      return null;
    }
    return parsed;
  } catch (e) {
    console.error('Failed to parse SSR data:', e);
    addToast('Failed to load page data. Please refresh.', 'error');
    return null;
  }
}

// Set while one filter change sets off another, so the pair sends one list request
let holdReloads = false;

/** Reloads the summary, list and pagination from the API's partials for the current filters. */
async function fetchAndRender(): Promise<void> {
  if (holdReloads) return;
  const filters = transactionFiltersStore.get();
  const state = transactionsDataStore.get();

  if (!filters.month) {
    console.error('No month filter set');
    return;
  }

  setLoading(true);
  announce('Loading transactions...');

  const params = buildTransactionParams({
    type: filters.type,
    user_id: filters.user_id || undefined,
    category_id: filters.category_id || undefined,
    category_ids: filters.category_ids.length > 0 ? filters.category_ids : undefined,
    account_id: filters.account_id || undefined,
    account_ids: filters.account_ids.length > 0 ? filters.account_ids : undefined,
    search: filters.search || undefined,
    month: filters.month,
    page: filters.page,
  });
  // The group sends `currency` (the filter); `_currency` picks the formatting currency
  params.set('_currency', state.currency);

  try {
    const result = await islands.refresh(params);
    if (result.status === 'superseded') return;
    hidePendingDeleteRows();
    syncRowPanel();
    reattachPaginationListeners();
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    setError(message);
    addToast(message || 'Failed to load transactions', 'error');
  }
  // Keep checkbox visuals aligned with store even when fetch fails
  syncCheckboxUI();
}

/**
 * Sync pagination state from the DOM data attributes after HTML replacement.
 * The PaginationPartial renders data-total, data-page-size, and data-current-page
 * on the container element which we use to keep the store in sync.
 */
function syncPaginationStateFromDOM(): void {
  const container = document.getElementById('pagination-container');
  if (!container) return;

  const total = parseInt(container.dataset.total || '0', 10);
  const pageSize = parseInt(container.dataset.pageSize || '50', 10);
  const currentPage = parseInt(container.dataset.currentPage || '1', 10);
  const totalPages = pageSize > 0 ? Math.ceil(total / pageSize) : 0;

  transactionsDataStore.setKey('pagination', {
    total,
    limit: pageSize,
    offset: (currentPage - 1) * pageSize,
    page: currentPage,
    totalPages,
  });
}

/**
 * Re-attach pagination event listeners after HTML replacement
 */
function reattachPaginationListeners(): void {
  // Sync store pagination state from the freshly rendered DOM
  syncPaginationStateFromDOM();

  const prevBtn = document.querySelector('[data-pagination-prev]');
  const nextBtn = document.querySelector('[data-pagination-next]');

  if (prevBtn) {
    prevBtn.addEventListener('click', () => {
      const page = transactionFiltersStore.get().page;
      handlePageChange(page - 1);
    });
  }

  if (nextBtn) {
    nextBtn.addEventListener('click', () => {
      const page = transactionFiltersStore.get().page;
      handlePageChange(page + 1);
    });
  }
}

/**
 * Handle type filter changes
 */
function handleTypeFilterChange(type: 'income' | 'expense'): void {
  transactionFiltersStore.setKey('type', type);
  transactionFiltersStore.setKey('page', 1);
  updateTypeFilterUI(type);
  // The category list shows only this type's categories and drops picks of the other type.
  // That drop reports a category change synchronously; this reload covers it.
  holdReloads = true;
  try {
    window.dispatchEvent(
      new CustomEvent('multiselect:filter', { detail: { id: 'category', filterType: type } })
    );
  } finally {
    holdReloads = false;
  }
  clearSelection();
  updateUrl();
  fetchAndRender();
}

/**
 * Update type filter button UI
 */
function updateTypeFilterUI(activeType: string): void {
  const hiddenInput = document.getElementById('type-filter-hidden') as HTMLInputElement | null;
  if (hiddenInput) hiddenInput.value = activeType;
  const buttons = document.querySelectorAll('[data-filter-type]');
  buttons.forEach((btn) => {
    const btnType = btn.getAttribute('data-filter-type');
    const isActive = btnType === activeType;

    btn.setAttribute('aria-pressed', String(isActive));

    // Update classes
    btn.classList.toggle('bg-surface', isActive);
    btn.classList.toggle('shadow', isActive);
    btn.classList.toggle('text-primary', isActive);
    btn.classList.toggle('text-ink/50', !isActive);
    btn.classList.toggle('hover:text-ink/70', !isActive);
  });
}

/**
 * Handle category filter changes (single)
 */
function handleCategoryFilterChange(categoryId: string): void {
  transactionFiltersStore.setKey('category_id', categoryId);
  transactionFiltersStore.setKey('category_ids', []);
  transactionFiltersStore.setKey('page', 1);
  clearSelection();
  updateUrl();
  fetchAndRender();
}

/**
 * Handle category filter changes (multi-select)
 */
function handleCategoryIdsFilterChange(categoryIds: string[]): void {
  transactionFiltersStore.setKey('category_ids', categoryIds);
  transactionFiltersStore.setKey('category_id', ''); // Clear single category
  transactionFiltersStore.setKey('page', 1);
  clearSelection();
  updateUrl();
  fetchAndRender();
}

/**
 * Handle account filter changes (multi-select)
 */
function handleAccountIdsFilterChange(accountIds: string[]): void {
  // A pick in the account filter replaces a lone account_id from the URL; both would AND together
  transactionFiltersStore.setKey('account_id', '');
  transactionFiltersStore.setKey('account_ids', accountIds);
  transactionFiltersStore.setKey('page', 1);
  clearSelection();
  updateUrl();
  fetchAndRender();
}

function handleMemberFilterChange(userId: string): void {
  transactionFiltersStore.setKey('user_id', userId);
  transactionFiltersStore.setKey('page', 1);
  clearSelection();
  updateUrl();
  fetchAndRender();
}

/** Puts the store's search, category, account and member filters back into their controls. */
function syncFilterControls(): void {
  const filters = transactionFiltersStore.get();
  const searchInput = document.getElementById('search-input') as HTMLInputElement | null;
  if (searchInput) searchInput.value = filters.search;
  const categoryInput = document.getElementById('category-filter') as HTMLInputElement | null;
  if (categoryInput) categoryInput.value = filters.category_ids.join(',');
  const accountInput = document.getElementById('account-filter') as HTMLInputElement | null;
  if (accountInput) accountInput.value = filters.account_ids.join(',');
  window.dispatchEvent(
    new CustomEvent('multiselect:sync', {
      detail: { id: 'category', selectedIds: filters.category_ids },
    })
  );
  window.dispatchEvent(
    new CustomEvent('multiselect:sync', {
      detail: { id: 'account', selectedIds: filters.account_ids },
    })
  );
  setMemberFilterUI(filters.user_id);
  updateFilterBadges();
}

/** A chip's remove button: drop one value of one filter. */
function removeFilterValue(param: string, value: string): void {
  if (!isNarrowingFilterKey(param)) return;
  const filters = transactionFiltersStore.get();
  const current = filters[param];
  transactionFiltersStore.set({
    ...filters,
    [param]: Array.isArray(current) ? current.filter((id) => id !== value) : '',
  });
  applyFilterEdit();
}

/** Clear all: drops search, category, account and member filters; type and month stay. */
function clearNarrowingFilters(): void {
  transactionFiltersStore.set({ ...transactionFiltersStore.get(), ...emptyNarrowingFilters() });
  applyFilterEdit();
}

function applyFilterEdit(): void {
  if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
  transactionFiltersStore.setKey('page', 1);
  syncFilterControls();
  clearSelection();
  updateUrl();
  fetchAndRender();
}

/**
 * Handle month filter changes
 */
function handleMonthFilterChange(month: string): void {
  transactionFiltersStore.setKey('month', month);
  transactionFiltersStore.setKey('page', 1);
  clearSelection();
  updateUrl();
  updateMonthNavigationUI();
  fetchAndRender();
}

/** Syncs every period navigator's buttons, the desktop and phone copies alike. */
function updateMonthNavigationUI(): void {
  const monthKeys = transactionsDataStore.get().availableMonths.map((m) => m.key);
  const { hasPrev, hasNext } = monthNavState(monthKeys, transactionFiltersStore.get().month);
  setNavButtons('prev', hasPrev);
  setNavButtons('next', hasNext);
}

function setNavButtons(direction: 'prev' | 'next', enabled: boolean): void {
  const attribute = direction === 'prev' ? 'data-has-prev' : 'data-has-next';
  document
    .querySelectorAll<HTMLButtonElement>(`[data-period-nav="${direction}"]`)
    .forEach((button) => {
      button.disabled = !enabled;
      button.setAttribute(attribute, String(enabled));
      button.setAttribute('aria-disabled', String(!enabled));
      button.classList.toggle('opacity-30', !enabled);
      button.classList.toggle('cursor-not-allowed', !enabled);
      button.classList.toggle('pointer-events-none', !enabled);
    });
}

/**
 * Handle search input changes (debounced)
 */
function handleSearchInput(searchValue: string): void {
  if (searchDebounceTimer) {
    clearTimeout(searchDebounceTimer);
  }

  searchDebounceTimer = setTimeout(() => {
    transactionFiltersStore.setKey('search', searchValue);
    transactionFiltersStore.setKey('page', 1);
    clearSelection();
    updateUrl();
    fetchAndRender();
  }, SEARCH_DEBOUNCE_MS);
}

/**
 * Handle pagination
 */
function handlePageChange(page: number): void {
  const state = transactionsDataStore.get();
  if (page < 1 || page > state.pagination.totalPages) return;

  transactionFiltersStore.setKey('page', page);
  clearSelection();
  updateUrl();

  // Scroll to top of list
  const listCard = document.getElementById('transaction-list-card');
  if (listCard) {
    listCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  fetchAndRender();
}

/**
 * Handle transaction deletion
 */
async function handleDelete(transactionId: string, details: DeleteDetails): Promise<void> {
  const dialog = document.getElementById('delete-dialog') as HTMLDialogElement | null;
  const deleteDetails = document.getElementById('delete-dialog-details') as HTMLElement | null;
  const deleteError = dialog?.querySelector('[data-confirm-error]') as HTMLElement | null;
  const confirmBtn = dialog?.querySelector('[data-confirm-action]') as HTMLButtonElement | null;

  if (!dialog || !confirmBtn) return;

  // Store transaction ID on the button to prevent race conditions
  confirmBtn.setAttribute('data-pending-delete-id', transactionId);

  // Populate dialog details
  if (deleteDetails) {
    try {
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
    } catch (e) {
      console.error('Failed to parse transaction details:', e);
      deleteDetails.classList.add('hidden');
    }
  }

  // Hide any previous error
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

function announce(message: string): void {
  const liveRegion = document.getElementById('transactions-live-region');
  if (liveRegion) liveRegion.textContent = message;
}

/** A swiped-away row's DELETE settled while this page is open. */
function onSwipeDeleteSettled(transactionId: string, error: unknown): void {
  if (!initialized) return;
  if (!error) removeTransaction(transactionId);
  invalidateAllCache();
  void fetchAndRender();
}

/**
 * Execute the confirmed delete action
 */
async function executeDelete(confirmBtn: HTMLButtonElement): Promise<void> {
  const dialog = document.getElementById('delete-dialog') as HTMLDialogElement | null;
  const deleteError = dialog?.querySelector('[data-confirm-error]') as HTMLElement | null;

  // Get transaction ID from button attribute (prevents race conditions)
  const transactionId = confirmBtn.getAttribute('data-pending-delete-id');
  if (!transactionId || !dialog) return;

  try {
    setConfirmLoading(confirmBtn, true);

    await deleteTransaction(transactionId);

    // Invalidate cache since data changed
    invalidateAllCache();

    // Update store
    removeTransaction(transactionId);

    // Close dialog
    closeConfirmationModal(dialog);
    // Before the reload: if it fails, the panel must not keep offering the deleted row
    closeRowPanelFor(transactionId);

    // Show success toast
    addToast('Transaction deleted successfully', 'success');

    // Re-fetch and render using server HTML to update list with deleted state (strikethrough)
    await fetchAndRender();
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

/**
 * Update URL with current filter state
 */
function updateUrl(): void {
  const filters = transactionFiltersStore.get();
  const url = new URL(window.location.href);

  for (const key of ['type', ...NARROWING_FILTER_KEYS, 'month', 'page']) {
    url.searchParams.delete(key);
  }

  url.searchParams.set('type', filters.type);
  for (const key of NARROWING_FILTER_KEYS) {
    const value = filters[key];
    const text = Array.isArray(value) ? value.join(',') : value;
    if (text) url.searchParams.set(key, text);
  }
  if (filters.month) url.searchParams.set('month', filters.month);
  if (filters.page > 1) url.searchParams.set('page', String(filters.page));

  window.history.replaceState({}, '', url.toString());
}

/**
 * Handle browser back/forward navigation
 */
function handlePopState(): void {
  const params = new URL(window.location.href).searchParams;
  transactionFiltersStore.set({
    ...transactionFiltersStore.get(),
    ...narrowingFiltersFrom(params),
    type: params.get('type') === 'income' ? 'income' : 'expense',
    month: params.get('month') ?? '',
    page: parseInt(params.get('page') ?? '1', 10),
  });

  // Update UI to reflect new state
  const filters = transactionFiltersStore.get();
  updateTypeFilterUI(filters.type);
  syncFilterControls();

  const monthInput = document.getElementById('month-filter') as HTMLInputElement | null;
  if (monthInput && filters.month) monthInput.value = filters.month;

  updateMonthNavigationUI();
  clearSelection();
  fetchAndRender();
}

function cleanupTransactionsPage(): void {
  // A soft navigation never fires pagehide
  flushSwipeDeletes();
  eventController?.abort();
  eventController = null;
  islands.abort();
  if (searchDebounceTimer) {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = null;
  }
  initialized = false;

  const liveRegion = document.getElementById('transactions-live-region');
  liveRegion?.remove();
}

/**
 * Set up event listeners
 */
function setupEventListeners(): void {
  eventController?.abort();
  eventController = new AbortController();
  const { signal } = eventController;

  // Type filter buttons
  document.querySelectorAll('[data-filter-type]').forEach((btn) => {
    btn.addEventListener(
      'click',
      (e: Event) => {
        e.preventDefault();
        const type = btn.getAttribute('data-filter-type') as 'income' | 'expense';
        handleTypeFilterChange(type);
      },
      { signal }
    );
  });

  // filterChange events are handled by the global listener set up at module load time
  // This ensures events aren't lost if they fire before initialization completes

  // Month navigation is handled by PeriodNavigator.client.ts which dispatches
  // 'monthChange' events caught by TransactionFiltersBar, then forwarded as
  // 'filterChange' events handled by the global listener above.
  // No duplicate handler needed here.

  // Search input
  const searchInput = document.getElementById('search-input');
  if (searchInput) {
    searchInput.addEventListener(
      'input',
      (e) => {
        const value = (e.target as HTMLInputElement).value;
        handleSearchInput(value);
      },
      { signal }
    );

    // Prevent form submission on Enter
    searchInput.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
        }
      },
      { signal }
    );
  }

  // Prevent form submission (we handle everything client-side)
  const filterForm = document.getElementById('transaction-filters-form');
  if (filterForm) {
    filterForm.addEventListener(
      'submit',
      (e) => {
        e.preventDefault();
      },
      { signal }
    );
  }

  // Pagination buttons
  const prevBtn = document.querySelector('[data-pagination-prev]');
  if (prevBtn) {
    prevBtn.addEventListener(
      'click',
      () => {
        const page = transactionFiltersStore.get().page;
        handlePageChange(page - 1);
      },
      { signal }
    );
  }

  const nextBtn = document.querySelector('[data-pagination-next]');
  if (nextBtn) {
    nextBtn.addEventListener(
      'click',
      () => {
        const page = transactionFiltersStore.get().page;
        handlePageChange(page + 1);
      },
      { signal }
    );
  }

  // Bulk actions
  initBulkActions(signal);
  initBulkDeleteConfirmation(signal);
  setOnBulkActionComplete(() => fetchAndRender());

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

  // Confirm delete button in dialog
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

  // Reset filters button
  document.addEventListener(
    'click',
    (e) => {
      const target = e.target as HTMLElement;
      const resetBtn = target.closest('[data-reset-filters]') as HTMLElement | null;
      if (resetBtn) {
        e.preventDefault();

        // Get current month from the button's data attribute, with fallback to SSR data
        const ssrContainer = document.getElementById('transactions-page');
        const ssrDataAttr = ssrContainer?.dataset.ssrData;
        let fallbackMonth = '';
        if (ssrDataAttr) {
          try {
            fallbackMonth = JSON.parse(ssrDataAttr).currentMonth || '';
          } catch {
            // ignore parse errors
          }
        }
        const currentMonth = resetBtn.dataset.currentMonth || fallbackMonth;

        transactionFiltersStore.set({
          ...emptyNarrowingFilters(),
          type: 'expense',
          currency: '',
          start_date: '',
          end_date: '',
          page: 1,
          month: currentMonth,
        });

        // Emptied before the reset event, so the filter lists have nothing left to report
        updateTypeFilterUI('expense');
        syncFilterControls();
        window.dispatchEvent(
          new CustomEvent('multiselect:filter', {
            detail: { id: 'category', filterType: 'expense' },
          })
        );
        updateUrl();
        clearSelection();
        fetchAndRender();

        // Dispatch filtersReset so PeriodNavigator and TransactionFiltersBar can sync their internal state
        window.dispatchEvent(
          new CustomEvent(FILTERS_RESET_EVENT, { detail: { month: currentMonth } })
        );
      }
    },
    { signal }
  );

  document.addEventListener(
    'click',
    (e) => {
      const target = e.target as Element;
      const remove = target.closest<HTMLElement>('[data-remove-filter]');
      if (remove) {
        // The chip goes with the reload; keep focus in the chip row, not on <body>
        const row = remove.closest('[data-filter-chips]');
        removeFilterValue(remove.dataset.removeFilter ?? '', remove.dataset.filterValue ?? '');
        if (row) document.querySelector<HTMLElement>('[data-filter-sheet-open]')?.focus();
        return;
      }
      if (target.closest('[data-clear-filters]')) {
        const inChips = target.closest('[data-filter-chips]');
        clearNarrowingFilters();
        if (inChips) document.querySelector<HTMLElement>('[data-filter-sheet-open]')?.focus();
      }
    },
    { signal }
  );

  window.addEventListener(
    PERIOD_CHANGE_EVENT,
    ((e: CustomEvent<{ period?: string }>) => {
      if (e.detail?.period) handleMonthFilterChange(e.detail.period);
    }) as EventListener,
    { signal }
  );

  // Refresh list when transactions are added/edited in the drawer
  document.addEventListener(
    'transactions-changed',
    () => {
      invalidateAllCache();
      transactionFiltersStore.setKey('page', 1);
      clearSelection();
      updateUrl();
      fetchAndRender();
    },
    { signal }
  );

  initSwipeDelete(signal, { onSettled: onSwipeDeleteSettled, announce });

  // Browser back/forward
  window.addEventListener('popstate', handlePopState, { signal });
  window.addEventListener('beforeunload', cleanupTransactionsPage, { signal });
}

/**
 * Initialize the transactions page
 */
export function initTransactionsPage(): void {
  if (!document.getElementById('transactions-page')) return;

  // Prevent duplicate initialization (important for SPA navigation)
  if (initialized) {
    return;
  }
  initialized = true;

  // Parse and initialize from SSR data
  const ssrData = parseSSRData();
  if (ssrData) {
    initializeFromSSR(ssrData);
    initFiltersFromSSR(ssrData.filters);
    // Note: We don't cache SSR data because it's pre-filtered by type.
    // First filter interaction will fetch all month data and cache it.
  }

  // Set up event listeners
  setupEventListeners();

  // Re-register cleanup listeners for each initialization cycle.
  document.addEventListener('astro:before-swap', cleanupTransactionsPage, { once: true });

  // Process any filterChange events that were buffered before initialization
  while (pendingFilterEvents.length > 0) {
    const event = pendingFilterEvents.shift();
    if (event) {
      processFilterChangeEvent(event);
    }
  }

  // Announce to screen readers that the page is interactive
  const liveRegion = document.createElement('div');
  liveRegion.setAttribute('role', 'status');
  liveRegion.setAttribute('aria-live', 'polite');
  liveRegion.setAttribute('aria-atomic', 'true');
  liveRegion.className = 'sr-only';
  liveRegion.id = 'transactions-live-region';
  document.body.appendChild(liveRegion);
}

document.addEventListener('astro:page-load', initTransactionsPage);
