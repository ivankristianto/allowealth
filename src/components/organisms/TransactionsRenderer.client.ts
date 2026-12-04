/**
 * Transactions Renderer
 *
 * DOM rendering functions for the transactions page.
 * Uses server-rendered HTML fragments (HTMX-style) for consistency
 * between SSR and client-side updates.
 *
 * Uses Motion for animations and respects prefers-reduced-motion.
 */

import { animate } from 'motion/mini';
import { animationDuration } from '@/lib/tokens';
import type { FetchTransactionsHtmlResponse } from '@/lib/api/transactionsApiClient';
import {
  createSanitizedHtmlContainer,
  replaceWithSanitizedHtml,
} from '@/lib/dom/sanitize-fragment';

// Check if user prefers reduced motion
const prefersReducedMotion =
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Animation durations
const ANIMATION_DURATION = prefersReducedMotion ? 0 : animationDuration.normal;
const STAGGER_DELAY = prefersReducedMotion ? 0 : 0.05;

// =============================================================================
// LOADING STATE FUNCTIONS
// =============================================================================

// The summary partial holds a phone strip (md:hidden) and a card grid (hidden md:grid).
// Toggle only the region and skeleton wrappers, with attributes: removing a hidden class
// from the grid shows it on phones, and adding one loses to md:grid. The region stays in
// the layout (inert:invisible) under the skeleton, so loading never changes its height.
function summaryElements() {
  return {
    region: document.getElementById('transaction-summary'),
    skeleton: document.getElementById('summary-cards-skeleton'),
  };
}

export function showSummaryLoadingState(): void {
  const { region, skeleton } = summaryElements();
  if (region) {
    region.inert = true;
    region.setAttribute('aria-busy', 'true');
  }
  if (skeleton) skeleton.hidden = false;
}

export function hideSummaryLoadingState(): void {
  const { region, skeleton } = summaryElements();
  if (skeleton) skeleton.hidden = true;
  if (region) {
    region.inert = false;
    region.removeAttribute('aria-busy');
  }
}

/**
 * Show loading state for transaction list
 */
export function showLoadingState(): void {
  const skeleton = document.getElementById('transaction-list-skeleton');
  const list = document.getElementById('transaction-list');

  if (skeleton) skeleton.classList.remove('hidden');
  if (list) list.classList.add('opacity-50', 'pointer-events-none');

  // Show summary cards loading state
  showSummaryLoadingState();

  // Announce to screen readers
  const liveRegion = document.getElementById('transactions-live-region');
  if (liveRegion) {
    liveRegion.textContent = 'Loading transactions...';
  }
}

/**
 * Hide loading state for transaction list
 */
export function hideLoadingState(): void {
  const skeleton = document.getElementById('transaction-list-skeleton');
  const list = document.getElementById('transaction-list');

  if (skeleton) skeleton.classList.add('hidden');
  if (list) list.classList.remove('opacity-50', 'pointer-events-none');

  // Hide summary cards loading state
  hideSummaryLoadingState();
}

// =============================================================================
// ANIMATION HELPERS
// =============================================================================

/**
 * Animate row removal with collapse effect
 */
export async function animateRowRemoval(row: HTMLElement): Promise<void> {
  if (prefersReducedMotion) {
    row.remove();
    return;
  }

  await animate(
    row,
    {
      opacity: [1, 0],
      height: [row.offsetHeight, 0],
      marginTop: 0,
      marginBottom: 0,
      paddingTop: 0,
      paddingBottom: 0,
    },
    { duration: ANIMATION_DURATION }
  ).finished;

  row.remove();
}

// =============================================================================
// HTML INJECTION FUNCTIONS (Server-rendered HTML)
// =============================================================================

/**
 * Render transaction list from server-rendered HTML
 *
 * Uses server-rendered HTML instead of client-side DOM construction.
 * This ensures consistency between SSR and client-side updates.
 */
export function renderTransactionListHtml(html: string): void {
  const listContainer = document.getElementById('transaction-list');
  if (!listContainer) {
    console.error('[TransactionsRenderer] #transaction-list container not found!');
    return;
  }

  // Inject the HTML
  replaceWithSanitizedHtml(listContainer, html);

  // Animate new rows
  if (!prefersReducedMotion) {
    const rows = listContainer.querySelectorAll('[data-transaction-card]');
    rows.forEach((row, index) => {
      animate(
        row as HTMLElement,
        { opacity: [0, 1], y: [10, 0] },
        { duration: ANIMATION_DURATION, delay: index * STAGGER_DELAY }
      );
    });
  }

  // Announce to screen readers
  const liveRegion = document.getElementById('transactions-live-region');
  if (liveRegion) {
    const count = listContainer.querySelectorAll('[data-transaction-card]').length;
    liveRegion.textContent = count > 0 ? `Showing ${count} transactions` : 'No transactions found';
  }
}

/** Replaces everything in the summary region, so no old strip or grid can survive. */
export function renderSummaryCardsHtml(html: string): void {
  const { region } = summaryElements();
  if (!region) {
    console.error('[TransactionsRenderer] #transaction-summary region not found!');
    return;
  }
  replaceWithSanitizedHtml(region, html);
}

/**
 * Render pagination from server-rendered HTML
 */
export function renderPaginationHtml(html: string): void {
  const paginationContainer = document.getElementById('pagination-container');
  if (!paginationContainer) {
    console.error('[TransactionsRenderer] #pagination-container not found!');
    return;
  }

  // Replace the entire pagination container
  const temp = createSanitizedHtmlContainer(html);
  const newPagination = temp.firstElementChild;

  if (newPagination && paginationContainer.parentElement) {
    paginationContainer.parentElement.replaceChild(newPagination, paginationContainer);
  }
}

/**
 * Render all partials from an HTML response
 *
 * Convenience function that handles all three partials from a single API response.
 */
export function renderFromHtmlResponse(response: FetchTransactionsHtmlResponse): void {
  const { partials } = response;

  if (partials.list) {
    renderTransactionListHtml(partials.list);
  }

  if (partials.summary) {
    renderSummaryCardsHtml(partials.summary);
  }

  if (partials.pagination) {
    renderPaginationHtml(partials.pagination);
  }
}
