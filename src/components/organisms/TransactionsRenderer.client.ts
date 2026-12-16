/**
 * Row animations for the transactions page. Loading state and the region swaps
 * live in the page's island group (src/lib/islands/island-group.client.ts).
 */

import { animate } from 'motion/mini';
import { easings } from '@/lib/animations';
import { fadeUpdatedRegion } from '@/lib/animations/fade-updated-region.client';
import { animationDuration } from '@/lib/tokens';
import { replaceWithSanitizedHtml } from '@/lib/dom/sanitize-fragment';

/** Folds a row to nothing without removing it, so Undo can bring it back. */
export async function animateRowCollapse(row: HTMLElement): Promise<void> {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  row.style.overflow = 'hidden';
  await animate(
    row,
    { height: [row.offsetHeight, 0], opacity: [1, 0] },
    { duration: animationDuration.normal, ease: easings.default }
  ).finished;
  row.style.removeProperty('overflow');
  row.style.removeProperty('height');
  row.style.removeProperty('opacity');
}

// =============================================================================
// HTML INJECTION FUNCTIONS (Server-rendered HTML)
// =============================================================================

/** Swaps in the list partial, fades in the region and announces the count. */
export function renderTransactionListHtml(listContainer: HTMLElement, html: string): void {
  replaceWithSanitizedHtml(listContainer, html);

  fadeUpdatedRegion(listContainer);

  const liveRegion = document.getElementById('transactions-live-region');
  if (liveRegion) {
    const count = listContainer.querySelectorAll('[data-transaction-card]').length;
    liveRegion.textContent = count > 0 ? `Showing ${count} transactions` : 'No transactions found';
  }
}
