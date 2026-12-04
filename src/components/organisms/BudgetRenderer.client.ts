/**
 * Region renderers for the budget page's island group, plus the screen reader live region.
 * The group owns loading (inert + aria-busy); regions dim through `inert:opacity-50`.
 * See docs/architecture/002-interactive-pages.md.
 */

import { animate } from 'motion/mini';
import { animationDuration } from '@/lib/tokens';
import { dispatchReinitEvent } from '@/lib/utils/dom';
import { replaceWithSanitizedHtml } from '@/lib/dom/sanitize-fragment';

const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const ANIMATION_DURATION = prefersReducedMotion() ? 0 : animationDuration.normal;
const STAGGER_DELAY = prefersReducedMotion() ? 0 : 0.05;

function getLiveRegion(): HTMLElement {
  let liveRegion = document.getElementById('budget-live-region');
  if (!liveRegion) {
    liveRegion = document.createElement('div');
    liveRegion.id = 'budget-live-region';
    liveRegion.setAttribute('aria-live', 'polite');
    liveRegion.setAttribute('aria-atomic', 'true');
    liveRegion.className = 'sr-only';
    document.body.appendChild(liveRegion);
  }
  return liveRegion;
}

export function announceToScreenReader(message: string): void {
  const liveRegion = getLiveRegion();
  // Clearing first makes screen readers repeat an identical message
  liveRegion.textContent = '';
  setTimeout(() => {
    liveRegion.textContent = message;
  }, 50);
}

/** Fades a region in, then drops the inline opacity so `inert:opacity-50` works next time. */
function fadeIn(region: HTMLElement, keyframes: Parameters<typeof animate>[1], duration: number) {
  if (prefersReducedMotion()) return;
  void animate(region, keyframes, { duration }).finished.then(() => {
    region.style.removeProperty('opacity');
    region.style.removeProperty('transform');
  });
}

export function renderBudgetSummary(region: HTMLElement, html: string): void {
  replaceWithSanitizedHtml(region, html);
  fadeIn(region, { opacity: [0.5, 1] }, ANIMATION_DURATION);
  // BudgetSummary re-reads its Budget Allocations panel
  dispatchReinitEvent('budget-summary:reinit');
  announceToScreenReader('Budget summary updated');
}

export function renderBudgetCards(region: HTMLElement, html: string): void {
  replaceWithSanitizedHtml(region, html);
  const cards = region.querySelectorAll<HTMLElement>('[data-budget-card]');
  if (!prefersReducedMotion()) {
    cards.forEach((card, index) => {
      animate(
        card,
        { opacity: [0, 1], y: [10, 0] },
        { duration: ANIMATION_DURATION, delay: index * STAGGER_DELAY }
      );
    });
  }
  announceToScreenReader(
    cards.length > 0 ? `${cards.length} budget cards loaded` : 'No budget categories found'
  );
}

export function renderBudgetAdvice(region: HTMLElement, html: string): void {
  replaceWithSanitizedHtml(region, html);
  if (html.trim()) fadeIn(region, { opacity: [0, 1], x: [-20, 0] }, ANIMATION_DURATION * 1.2);
}

/**
 * Update the data-expense-categories attribute on the budget container.
 *
 * After HTML refresh, the container's category-budget mapping is stale.
 * The API includes a meta partial with fresh category/budget ID data
 * so inline editing can look up budget IDs for newly created budgets.
 */
export function updateCategoryBudgetMeta(metaJson: string): void {
  const container = document.querySelector('[data-budget-container]');
  if (!container) return;

  try {
    // Validate JSON is parseable before setting attribute
    const meta = JSON.parse(metaJson) as Array<{ id: string; budget_id: string }>;
    if (!Array.isArray(meta)) return;

    // Merge with existing categories to preserve fields not in meta (e.g., name, type)
    const existingJson = container.getAttribute('data-expense-categories');
    if (existingJson) {
      const existing = JSON.parse(existingJson) as Array<Record<string, unknown>>;
      const metaMap = new Map(meta.map((m) => [m.id, m]));

      const merged = existing.map((cat) => {
        const fresh = metaMap.get(cat.id as string);
        return fresh ? { ...cat, budget_id: fresh.budget_id } : cat;
      });

      // Add any categories from meta that weren't in existing (new budgets)
      for (const m of meta) {
        if (!existing.some((cat) => cat.id === m.id)) {
          merged.push(m);
        }
      }

      container.setAttribute('data-expense-categories', JSON.stringify(merged));
    } else {
      container.setAttribute('data-expense-categories', metaJson);
    }
  } catch {
    // Silently ignore parse errors — inline edit will show "refresh page" message
  }
}

/**
 * Re-initialize any event listeners on dynamically loaded content
 *
 * Call this after injecting new HTML to ensure event handlers work.
 */
export function reinitializeEventHandlers(): void {
  // Re-dispatch a custom event that the page can listen to for setting up handlers
  document.dispatchEvent(new CustomEvent('budget-content-updated'));
}
