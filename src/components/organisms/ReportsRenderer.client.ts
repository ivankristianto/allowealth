/**
 * Region renderers for the report pages' island group: swap the partial in, then fade it in.
 * The group owns the loading state (inert + aria-busy); regions dim through `inert:opacity-50`.
 */

import { watchBars } from '@/lib/animations/draw-on-view.client';
import { fadeUpdatedRegion } from '@/lib/animations/fade-updated-region.client';
import { dispatchReinitEvent } from '@/lib/utils/dom';
import { replaceWithSanitizedHtml } from '@/lib/dom/sanitize-fragment';

export function renderReportRegion(region: HTMLElement, html: string): void {
  replaceWithSanitizedHtml(region, html);
  watchBars(region);
  fadeUpdatedRegion(region, 0.16);
  dispatchReinitEvent('scroll-hints:reinit');
}

/** BudgetSummary re-reads its Budget Allocations panel after the swap. */
export function renderReportSummary(region: HTMLElement, html: string): void {
  renderReportRegion(region, html);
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
