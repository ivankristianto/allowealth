/**
 * Table renderer for the budget history island group. The group owns the loading state;
 * the region dims through `inert:opacity-50` and the footnote spinner follows its aria-busy.
 */

import { animate } from 'motion/mini';
import { animationDuration } from '@/lib/tokens';
import { replaceWithSanitizedHtml } from '@/lib/dom/sanitize-fragment';

// Check if user prefers reduced motion
const prefersReducedMotion =
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Animation durations
const ANIMATION_DURATION = prefersReducedMotion ? 0 : animationDuration.normal;
const STAGGER_DELAY = prefersReducedMotion ? 0 : 0.03;

/** Says what the history table is doing, through the page's live region. */
export function announceHistory(message: string): void {
  const liveRegion = document.getElementById('budget-history-live-region');
  if (liveRegion) liveRegion.textContent = message;
}

/** Swaps the table region's contents, staggers the rows in and announces what loaded. */
export function renderHistoryTable(region: HTMLElement, html: string): void {
  replaceWithSanitizedHtml(region, html);

  if (!prefersReducedMotion) {
    region.querySelectorAll('[data-history-row], [data-trend-row]').forEach((row, index) => {
      animate(
        row as HTMLElement,
        { opacity: [0, 1], y: [10, 0] },
        { duration: ANIMATION_DURATION, delay: index * STAGGER_DELAY }
      );
    });
  }

  // ProgressBar and ScrollHint only set up rows they were told about; bars stayed at 0% after a reload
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

/**
 * Update year toggle button states
 */
export function updateYearToggleState(selectedYear: number): void {
  const buttons = document.querySelectorAll('[data-year-option]');

  buttons.forEach((btn) => {
    const year = parseInt(btn.getAttribute('data-year-option') || '0', 10);
    const isActive = year === selectedYear;

    // Update aria-pressed
    btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');

    // Update visual styles
    btn.classList.toggle('bg-surface', isActive);
    btn.classList.toggle('shadow', isActive);
    btn.classList.toggle('text-primary', isActive);
    btn.classList.toggle('text-ink/50', !isActive);
  });
}
