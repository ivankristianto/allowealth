/**
 * Row animations for the transactions page. Loading state and the region swaps
 * live in the page's island group (src/lib/islands/island-group.client.ts).
 */

import { animate } from 'motion/mini';
import { animationDuration } from '@/lib/tokens';
import { replaceWithSanitizedHtml } from '@/lib/dom/sanitize-fragment';

// Check if user prefers reduced motion
const prefersReducedMotion =
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Animation durations
const ANIMATION_DURATION = prefersReducedMotion ? 0 : animationDuration.normal;
const STAGGER_DELAY = prefersReducedMotion ? 0 : 0.05;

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

/** Folds a row to nothing without removing it, so Undo can bring it back. */
export async function animateRowCollapse(row: HTMLElement): Promise<void> {
  if (prefersReducedMotion) return;
  row.style.overflow = 'hidden';
  await animate(
    row,
    { height: [row.offsetHeight, 0], opacity: [1, 0] },
    { duration: ANIMATION_DURATION }
  ).finished;
  row.style.removeProperty('overflow');
  row.style.removeProperty('height');
  row.style.removeProperty('opacity');
}

// =============================================================================
// HTML INJECTION FUNCTIONS (Server-rendered HTML)
// =============================================================================

/** Swaps in the list partial, staggers the rows in and announces the count. */
export function renderTransactionListHtml(listContainer: HTMLElement, html: string): void {
  replaceWithSanitizedHtml(listContainer, html);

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

  const liveRegion = document.getElementById('transactions-live-region');
  if (liveRegion) {
    const count = listContainer.querySelectorAll('[data-transaction-card]').length;
    liveRegion.textContent = count > 0 ? `Showing ${count} transactions` : 'No transactions found';
  }
}
