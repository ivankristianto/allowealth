/** The /budget island group: summary, copy action, card and table views, and advice. */

import type { Currency } from '@/lib/constants/currency';
import { createIslandGroup } from '@/lib/islands/island-group.client';
import {
  announceToScreenReader,
  reinitializeEventHandlers,
  renderBudgetAdvice,
  renderBudgetCards,
  renderBudgetSummary,
  updateCategoryBudgetMeta,
} from './BudgetRenderer.client';

export interface BudgetPeriod {
  year: number;
  month: number;
  currency: Currency;
}

export function createBudgetOverviewIslands(period: () => BudgetPeriod | null) {
  const islands = createIslandGroup({
    endpoint: '/api/budget/overview',
    regions: {
      summary: { render: renderBudgetSummary },
      // A button in the toolbar; dimming it would leave a hole in the bar
      'copy-action': { busy: false },
      cards: { render: renderBudgetCards },
      table: {},
      advice: { render: renderBudgetAdvice },
    },
    currency: () => period()?.currency ?? 'IDR',
  });

  /** Resolves true when this reload rendered; a newer reload or an abort resolves false. */
  async function refresh(): Promise<boolean> {
    const current = period();
    if (!current) return false;
    announceToScreenReader('Loading budget data...');
    const params = new URLSearchParams({
      year: String(current.year),
      month: String(current.month),
    });
    const result = await islands.refresh(params);
    if (result.status === 'superseded') return false;
    // `meta` is data for inline editing, not a region
    if (result.partials.meta) updateCategoryBudgetMeta(result.partials.meta);
    reinitializeEventHandlers();
    return true;
  }

  return { refresh, abort: () => islands.abort() };
}
