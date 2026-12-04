/**
 * Budget History Page Orchestrator
 *
 * Handles event coordination and data flow for the budget history page.
 * Manages year selection, view mode switching, data fetching, and rendering.
 */

import {
  initBudgetHistoryStore,
  setSelectedYear,
  setViewMode,
  setMonthRange,
  selectedYear,
  viewMode,
  monthRange,
  currency,
  getState,
} from '@/lib/stores/budgetHistoryStore';
import { createIslandGroup } from '@/lib/islands/island-group.client';
import {
  announceHistory,
  renderHistoryTable,
  updateYearToggleState,
} from './BudgetHistoryRenderer.client';
import { addToast } from '@/lib/stores/toastStore';
// A trends first paint renders no ProgressBar, so its script must come from here for Monthly reloads
import '@/components/atoms/ProgressBar.client';

let controller: AbortController | null = null;
let unsubscribeSelectedYear: (() => void) | null = null;
let unsubscribeViewMode: (() => void) | null = null;
let unsubscribeMonthRange: (() => void) | null = null;

// One table region, fed by the monthly history route or the category trends route
const islands = createIslandGroup({
  endpoint: '/api/budget/history',
  regions: { table: { render: renderHistoryTable } },
  currency: () => currency.get(),
});

// SSR data interface
interface SSRData {
  selectedYear: number;
  availableYears: number[];
  currency: Currency;
  viewMode?: 'monthly' | 'trends';
  monthRange?: 3 | 6 | 12;
}

/**
 * Initialize the budget history page
 */
export function initBudgetHistoryPage(): void {
  cleanupBudgetHistoryPage();
  controller = new AbortController();
  const { signal } = controller;

  // Get SSR data from the page container
  const pageContainer = document.getElementById('budget-history-page');
  if (!pageContainer) {
    console.error('[BudgetHistoryPage] Page container not found!');
    return;
  }

  const ssrDataAttr = pageContainer.getAttribute('data-ssr-data');
  if (!ssrDataAttr) {
    console.error('[BudgetHistoryPage] SSR data attribute not found!');
    return;
  }

  let ssrData: SSRData;
  try {
    ssrData = JSON.parse(ssrDataAttr);
  } catch (e) {
    console.error('[BudgetHistoryPage] Failed to parse SSR data:', e);
    return;
  }

  // Initialize the store with SSR data
  initBudgetHistoryStore({
    selectedYear: ssrData.selectedYear,
    availableYears: ssrData.availableYears,
    currency: ssrData.currency,
    viewMode: ssrData.viewMode,
    monthRange: ssrData.monthRange,
  });

  // Set up event listeners (all use AbortController signal for cleanup)
  setupYearToggleListeners(signal);
  setupViewTabListeners(signal);
  setupMonthRangeListeners(signal);

  // Subscribe to store changes
  unsubscribeSelectedYear = selectedYear.subscribe((year) => {
    updateYearToggleState(year);
    updateUrlState();
  });

  unsubscribeViewMode = viewMode.subscribe((mode) => {
    updateViewMode(mode);
  });

  // listen, not subscribe: the first paint already shows the trends for the URL's range
  unsubscribeMonthRange = monthRange.listen((months) => {
    updateMonthRangeState(months);
    if (viewMode.get() === 'trends') {
      updateUrlState();
      void loadTable(new URLSearchParams({ months: String(months) }), TRENDS_ENDPOINT);
    }
  });
}

/**
 * Set up event listeners for year toggle buttons
 */
function setupYearToggleListeners(signal: AbortSignal): void {
  const buttons = document.querySelectorAll('[data-year-option]');

  buttons.forEach((btn) => {
    btn.addEventListener(
      'click',
      async (e: Event) => {
        e.preventDefault();

        const yearAttr = btn.getAttribute('data-year-option');
        if (!yearAttr) return;

        const year = parseInt(yearAttr, 10);
        const state = getState();

        // Don't fetch if already selected
        if (year === state.selectedYear) return;

        setSelectedYear(year);
        await loadTable(new URLSearchParams({ year: String(year) }));
      },
      { signal }
    );
  });
}

/**
 * Set up event listeners for view mode tab buttons
 */
function setupViewTabListeners(signal: AbortSignal): void {
  const tabs = document.querySelectorAll('[data-view-tab]');
  tabs.forEach((tab) => {
    tab.addEventListener(
      'click',
      (e: Event) => {
        e.preventDefault();
        const mode = tab.getAttribute('data-view-tab') as 'monthly' | 'trends';
        if (!mode || mode === viewMode.get()) return;
        setViewMode(mode);

        const state = getState();
        void (mode === 'trends'
          ? loadTable(new URLSearchParams({ months: String(state.monthRange) }), TRENDS_ENDPOINT)
          : loadTable(new URLSearchParams({ year: String(state.selectedYear) })));
      },
      { signal }
    );
  });
}

/**
 * Set up event listeners for month range selector buttons
 */
function setupMonthRangeListeners(signal: AbortSignal): void {
  const buttons = document.querySelectorAll('[data-month-range]');
  buttons.forEach((btn) => {
    btn.addEventListener(
      'click',
      (e: Event) => {
        e.preventDefault();
        const range = parseInt(btn.getAttribute('data-month-range') || '6', 10) as 3 | 6 | 12;
        if (range === monthRange.get()) return;
        setMonthRange(range);
      },
      { signal }
    );
  });
}

/**
 * Update the UI when view mode changes
 */
function updateViewMode(mode: 'monthly' | 'trends'): void {
  const isTrends = mode === 'trends';

  // Update tab visual state
  document.querySelectorAll('[data-view-tab]').forEach((tab) => {
    const isActive = tab.getAttribute('data-view-tab') === mode;
    tab.setAttribute('aria-selected', isActive ? 'true' : 'false');
    tab.classList.toggle('bg-surface', isActive);
    tab.classList.toggle('shadow', isActive);
    tab.classList.toggle('text-primary', isActive);
    tab.classList.toggle('text-ink/50', !isActive);
    tab.classList.toggle('hover:text-ink/70', !isActive);
  });

  // Toggle year toggle vs month range visibility
  const yearToggle = document.querySelector('[data-year-toggle-group]');
  const monthRangeGroup = document.querySelector('[data-month-range-group]');
  const monthlyHeader = document.querySelector('[data-monthly-header]');

  if (yearToggle) yearToggle.classList.toggle('hidden', isTrends);
  if (monthRangeGroup) monthRangeGroup.classList.toggle('hidden', !isTrends);
  if (monthlyHeader) monthlyHeader.classList.toggle('hidden', isTrends);

  updateUrlState();
}

const TRENDS_ENDPOINT = '/api/budget/category-trends';

/** Reloads the table; only the newest reload renders, and only its failure shows a toast. */
async function loadTable(params: URLSearchParams, endpoint?: string): Promise<void> {
  announceHistory('Loading budget history...');
  try {
    await islands.refresh(params, { endpoint });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load budget history';
    addToast(message, 'error');
    console.error('[BudgetHistoryPage] Fetch error:', error);
  }
}

function updateMonthRangeState(months: 3 | 6 | 12): void {
  document.querySelectorAll('[data-month-range]').forEach((btn) => {
    const isActive = Number(btn.getAttribute('data-month-range')) === months;
    btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    btn.classList.toggle('bg-surface', isActive);
    btn.classList.toggle('shadow', isActive);
    btn.classList.toggle('text-primary', isActive);
    btn.classList.toggle('text-ink/50', !isActive);
    btn.classList.toggle('hover:text-ink/70', !isActive);
  });
}

/** Keeps the URL on the view a reload would paint: the year, or the trends range. */
function updateUrlState(): void {
  const url = new URL(window.location.href);
  if (viewMode.get() === 'trends') {
    url.searchParams.set('view', 'trends');
    url.searchParams.set('months', String(monthRange.get()));
    url.searchParams.delete('year');
  } else {
    url.searchParams.delete('view');
    url.searchParams.delete('months');
    url.searchParams.set('year', String(selectedYear.get()));
  }
  window.history.replaceState({}, '', url.toString());
}

function cleanupBudgetHistoryPage(): void {
  controller?.abort();
  controller = null;
  islands.abort();
  unsubscribeSelectedYear?.();
  unsubscribeSelectedYear = null;
  unsubscribeViewMode?.();
  unsubscribeViewMode = null;
  unsubscribeMonthRange?.();
  unsubscribeMonthRange = null;
}

/**
 * Re-export for use in inline scripts
 */
export { initBudgetHistoryPage as init };

document.addEventListener('astro:page-load', initBudgetHistoryPage);
document.addEventListener('astro:before-swap', cleanupBudgetHistoryPage);
