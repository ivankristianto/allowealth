/**
 * Region renderers for the report pages' island group: swap the partial in, then fade it in.
 * The group owns the loading state (inert + aria-busy); regions dim through `inert:opacity-50`.
 */

import { animate } from 'motion/mini';
import { dispatchReinitEvent } from '@/lib/utils/dom';
import { replaceWithSanitizedHtml } from '@/lib/dom/sanitize-fragment';

type AnimateOptions = Parameters<typeof animate>[2];

/** Swaps the region's contents and fades them in. */
export function renderReportRegion(region: HTMLElement, html: string): void {
  replaceWithSanitizedHtml(region, html);
  void animate(region, { opacity: [0, 1] }, { duration: 0.3, easing: 'ease-in' } as AnimateOptions)
    // An inline opacity left behind would beat inert:opacity-50 on the next reload
    .finished.then(() => region.style.removeProperty('opacity'));
}

/** Summary cards stagger in, and BudgetSummary re-reads its Budget Allocations panel. */
export function renderReportSummary(region: HTMLElement, html: string): void {
  renderReportRegion(region, html);
  region.querySelectorAll('[data-stat-card]').forEach((card, index) => {
    animate(
      card,
      { opacity: [0, 1], y: [20, 0] } as Parameters<typeof animate>[1],
      {
        delay: index * 0.1,
        duration: 0.4,
        easing: [0.22, 1, 0.36, 1],
      } as AnimateOptions
    );
  });
  dispatchReinitEvent('budget-summary:reinit');
}

export function renderReportCharts(region: HTMLElement, html: string): void {
  renderReportRegion(region, html);
  dispatchReinitEvent('charts:reinit');
}

export function announceToScreenReader(message: string): void {
  const announcement = document.createElement('div');
  announcement.setAttribute('role', 'status');
  announcement.setAttribute('aria-live', 'polite');
  announcement.className = 'sr-only';
  announcement.textContent = message;
  document.body.appendChild(announcement);
  setTimeout(() => announcement.remove(), 1000);
}
