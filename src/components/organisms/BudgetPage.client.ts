import { createBudgetOverviewIslands, type BudgetPeriod } from './BudgetOverviewIslands.client';
import {
  setupInlineEditHandlers,
  cleanupInlineEdit,
  cancelEditMode,
} from './BudgetInlineEdit.client';
import { syncCategoryPanel } from './BudgetCategoryPanel.client';
import { navigate } from 'astro:transitions/client';
import { isValidCurrency, type Currency } from '@/lib/constants/currency';
import { addToast } from '@/lib/stores/toastStore';
import { claimOverlayEntry } from '@/lib/ui/overlay-history.client';
import { decimalCompare } from '@/lib/utils/decimal';

interface BudgetUpdatedDetail {
  categoryId: string;
  budgetAmount: string;
  currency: string;
}

interface BudgetsCopiedDetail {
  targetMonth: number;
  targetYear: number;
  copiedCount: number;
}

interface BudgetsInitializedDetail {
  month: number;
  year: number;
  currency: Currency;
  initializedCount: number;
}

declare global {
  interface DocumentEventMap {
    'budget-updated': CustomEvent<BudgetUpdatedDetail>;
    'budgets-copied': CustomEvent<BudgetsCopiedDetail>;
    'budgets-initialized': CustomEvent<BudgetsInitializedDetail>;
  }
}

let page: HTMLElement | null = null;
let period: BudgetPeriod | null = null;
let listeners: AbortController | null = null;
let reviewFilter: 'attention' | 'exceeded' | null = null;
let filterTimer: ReturnType<typeof setTimeout> | undefined;
let closeShares: (() => void) | null = null;
const islands = createBudgetOverviewIslands(() => period);

const filterInput = () => page?.querySelector<HTMLInputElement>('#budget-filter-input');
const sortSelect = () => page?.querySelector<HTMLSelectElement>('#budget-sort-select');

function applyFilters(announce = true): void {
  if (!page) return;
  const input = filterInput();
  const query = input?.value.toLowerCase().trim() ?? '';
  const rows = [...page.querySelectorAll<HTMLElement>('[data-budget-table-row]')];
  let count = 0;

  for (const row of rows) {
    const matchesName = (row.dataset.categoryName ?? '').toLowerCase().includes(query);
    const matchesReview =
      reviewFilter === null ||
      (reviewFilter === 'exceeded'
        ? row.dataset.budgetStatus === 'exceeded'
        : row.dataset.budgetReview === 'true');
    row.hidden = !matchesName || !matchesReview;
    if (!row.hidden) count += 1;
  }

  const table = page.querySelector<HTMLElement>('[data-budget-scroll]');
  if (table) table.hidden = count === 0;
  const empty = page.querySelector<HTMLElement>('[data-table-filter-no-results]');
  if (empty) empty.hidden = count > 0 || (!query && reviewFilter === null);
  const unallocated = page.querySelector<HTMLElement>('[data-budget-no-allocations]');
  if (unallocated) unallocated.hidden = !!query || reviewFilter !== null;
  const note = page.querySelector<HTMLElement>('[data-budget-review-note]');
  if (note) note.hidden = reviewFilter === null;
  const label = page.querySelector<HTMLElement>('[data-budget-review-label]');
  if (label)
    label.textContent =
      reviewFilter === 'exceeded'
        ? 'Showing overspent categories'
        : 'Showing categories that need a look';
  const clear = page.querySelector<HTMLElement>('[data-budget-clear-search]');
  if (clear) clear.hidden = !input?.value;
  const status = page.querySelector<HTMLElement>('[data-budget-filter-status]');
  if (announce && status) status.textContent = `${count} of ${rows.length} categories`;
  syncCategoryPanel();
}

function sortBudgets(): void {
  const select = sortSelect();
  const body = page?.querySelector('[data-budget-table] tbody');
  if (!select || !body) return;
  const sortKey = select.value;
  const rows = [...body.querySelectorAll<HTMLElement>('[data-budget-table-row]')];
  rows.sort((a, b) => {
    const title = (a.dataset.sortTitle ?? '').localeCompare(b.dataset.sortTitle ?? '');
    switch (sortKey) {
      case 'title-asc':
        return title;
      case 'title-desc':
        return -title;
      case 'budget-desc':
        return decimalCompare(b.dataset.sortBudget ?? '0', a.dataset.sortBudget ?? '0') || title;
      case 'spent-desc':
        return decimalCompare(b.dataset.sortSpent ?? '0', a.dataset.sortSpent ?? '0') || title;
      default:
        return Number(b.dataset.sortUsage) - Number(a.dataset.sortUsage) || title;
    }
  });
  body.append(...rows);
}

function clearSearch(): void {
  clearTimeout(filterTimer);
  const input = filterInput();
  if (input) input.value = '';
  applyFilters();
  input?.focus();
}

function handleClick(event: MouseEvent): void {
  const target = (event.target as Element).closest<HTMLButtonElement>('button');
  if (!target) return;
  const shares = page?.querySelector<HTMLDialogElement>('#budget-all-shares');
  const filter = target.dataset.budgetReviewFilter;
  if (target.hasAttribute('data-budget-open-shares') && shares && !shares.open) {
    shares.showModal();
    const release = claimOverlayEntry(() => shares.close());
    const finish = () => {
      release();
      if (closeShares === close) closeShares = null;
    };
    const close = () => {
      shares.close();
      finish();
    };
    closeShares = close;
    shares.addEventListener('close', finish, { once: true });
  }
  if (target.hasAttribute('data-budget-close-shares')) shares?.close();
  if (filter === 'attention' || filter === 'exceeded') {
    reviewFilter = filter;
    const review = target.closest('details');
    if (review) review.open = false;
    applyFilters();
    page?.querySelector<HTMLElement>('[data-budget-clear-review]')?.focus();
  }
  if (
    target.hasAttribute('data-budget-clear-review') ||
    target.hasAttribute('data-budget-clear-all')
  ) {
    reviewFilter = null;
    if (target.hasAttribute('data-budget-clear-all')) clearSearch();
    else {
      applyFilters();
      filterInput()?.focus();
    }
  }
  if (target.hasAttribute('data-budget-clear-search')) clearSearch();
  if (target.hasAttribute('data-dismiss-advice')) {
    const advice = target.closest<HTMLElement>('[data-advice-banner]');
    if (advice) advice.hidden = true;
    filterInput()?.focus();
  }
}

function handleContentUpdated(): void {
  closeShares?.();
  cancelEditMode();
  sortBudgets();
  applyFilters();
}

async function handleBudgetUpdated(event: CustomEvent<BudgetUpdatedDetail>): Promise<void> {
  const active = document.activeElement as HTMLElement | null;
  const categoryId = event.detail.categoryId;
  const edited = active?.dataset.budgetEditable === categoryId;
  const originalPage = page;
  try {
    const updated = await islands.refresh();
    if (!updated || page !== originalPage || !edited) return;
    if (active?.isConnected && active.getClientRects().length > 0) return;
    // A refresh removes the old trigger. Keep focus if the user already moved it elsewhere.
    if (document.activeElement !== document.body && document.activeElement !== active) return;
    const replacement = page?.querySelector<HTMLElement>(
      `[data-budget-table-row]:not([hidden]) [data-budget-editable="${CSS.escape(categoryId)}"]`
    );
    const fallback = reviewFilter
      ? page?.querySelector<HTMLElement>('[data-budget-clear-review]')
      : filterInput();
    (
      replacement ??
      fallback ??
      page?.querySelector<HTMLElement>('#budget-categories-heading')
    )?.focus();
  } catch (error) {
    if (page !== originalPage) return;
    addToast(error instanceof Error ? error.message : 'Failed to refresh budget data', 'error');
    if (edited && document.activeElement === document.body) active?.focus();
  }
}

function handleBudgetsCopied(event: CustomEvent<BudgetsCopiedDetail>): void {
  const { targetMonth, targetYear, copiedCount } = event.detail;
  if (!period || copiedCount <= 0) return;
  const params = new URLSearchParams({
    year: String(targetYear),
    month: String(targetMonth),
    currency: period.currency,
  });
  navigate(`/budget?${params}`);
}

export function initBudgetPage(): void {
  if (listeners) return;
  const container = document.querySelector<HTMLElement>('[data-budget-page]');
  if (!container) return;
  const { year, month, currency } = container.dataset;
  if (!year || !month) return;
  page = container;
  period = {
    year: Number(year),
    month: Number(month),
    currency: currency && isValidCurrency(currency) ? currency : 'IDR',
  };
  listeners = new AbortController();
  const { signal } = listeners;
  setupInlineEditHandlers();
  page.addEventListener('click', handleClick, { signal });
  page.addEventListener(
    'input',
    (event) => {
      if (event.target !== filterInput()) return;
      clearTimeout(filterTimer);
      filterTimer = setTimeout(applyFilters, 150);
    },
    { signal }
  );
  page.addEventListener(
    'keydown',
    (event) => {
      if (event.target === filterInput() && event.key === 'Escape') {
        event.preventDefault();
        clearSearch();
      }
    },
    { signal }
  );
  page.addEventListener(
    'change',
    (event) => {
      if (event.target !== sortSelect()) return;
      sortBudgets();
      syncCategoryPanel();
    },
    { signal }
  );
  document.addEventListener('budget-updated', handleBudgetUpdated, { signal });
  document.addEventListener('budgets-copied', handleBudgetsCopied, { signal });
  document.addEventListener('budgets-initialized', () => window.location.reload(), { signal });
  document.addEventListener('budget-content-updated', handleContentUpdated, { signal });
  applyFilters(false);
}

export function cleanup(): void {
  if (!listeners) return;
  closeShares?.();
  cleanupInlineEdit();
  listeners.abort();
  listeners = null;
  islands.abort();
  clearTimeout(filterTimer);
  page = null;
  period = null;
  reviewFilter = null;
}
