/**
 * Table renderer for the budget history island group. The group owns the loading state;
 * the region dims through `inert:opacity-50` and the footnote spinner follows its aria-busy.
 */

import { animate } from 'motion/mini';
import { prefersReducedMotion, watchBars } from '@/lib/animations/draw-on-view.client';
import { animationDuration } from '@/lib/tokens';
import { replaceWithSanitizedHtml } from '@/lib/dom/sanitize-fragment';

const STAGGER_DELAY = 0.03;

export function announceHistory(message: string): void {
  const liveRegion = document.getElementById('budget-history-live-region');
  if (liveRegion) liveRegion.textContent = message;
}

function afterBarsAreMeasured(callback: () => void): void {
  requestAnimationFrame(() => requestAnimationFrame(callback));
}

function slideRowIn(row: HTMLElement, index: number): void {
  const entry = animate(
    row,
    { opacity: [0, 1], transform: ['translateY(10px)', 'none'] },
    { duration: animationDuration.normal, delay: index * STAGGER_DELAY, ease: 'easeOut' }
  );
  void entry.finished.then(() => {
    row.style.removeProperty('opacity');
    row.style.removeProperty('transform');
  });
}

/** Swaps the table region's contents, staggers the rows in and announces what loaded. */
export function renderHistoryTable(region: HTMLElement, html: string): void {
  replaceWithSanitizedHtml(region, html);
  watchBars(region);

  if (!prefersReducedMotion()) {
    const rows = region.querySelectorAll<HTMLElement>('[data-history-row], [data-trend-row]');
    rows.forEach((row) => (row.style.opacity = '0'));
    afterBarsAreMeasured(() => rows.forEach(slideRowIn));
  }

  document.dispatchEvent(new CustomEvent('budget-content-updated'));

  const historyRows = region.querySelectorAll('[data-history-row]').length;
  const trendRows = region.querySelectorAll('[data-trend-row]').length;
  if (historyRows > 0) announceHistory(`Showing ${historyRows} months of budget history`);
  else if (trendRows > 0) announceHistory(`Showing trends for ${trendRows} budget categories`);
  else announceHistory('No budget data available');
}

// =============================================================================
// YEAR TOGGLE FUNCTIONS
// =============================================================================

export function updateYearToggleState(selectedYear: number): void {
  const buttons = document.querySelectorAll('[data-year-option]');

  buttons.forEach((btn) => {
    const year = parseInt(btn.getAttribute('data-year-option') || '0', 10);
    const isActive = year === selectedYear;

    btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');

    btn.classList.toggle('bg-surface', isActive);
    btn.classList.toggle('shadow', isActive);
    btn.classList.toggle('text-primary', isActive);
    btn.classList.toggle('text-ink/50', !isActive);
  });
}
