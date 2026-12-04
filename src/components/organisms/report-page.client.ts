/**
 * Shared controller for the overview, expenses and income report pages.
 * Each page names its island regions and copy; state, URL and the selector live here.
 */

import { announceToScreenReader, renderReportRegion } from './ReportsRenderer.client';
import { initPeriodNavigator } from '@/components/molecules/PeriodNavigator.client';
import {
  createIslandGroup,
  type IslandGroup,
  type IslandRegionConfig,
} from '@/lib/islands/island-group.client';
import { buildReportUrl } from '@/lib/reporting/report-state';
import { addToast } from '@/lib/stores/toastStore';
import { getWorkspaceMonth } from '@/lib/utils/workspace-time.client';
import { isValidCurrency, type Currency } from '@/lib/constants/currency';

export type ReportRange = 'monthly' | 'yearly';

export interface ReportState {
  range: ReportRange;
  period: string;
  currency: Currency;
}

export interface ReportRenderMessages {
  /** Appended to "Monthly"/"Yearly" for the screen reader announcement */
  updated: string;
  loadError: string;
}

export interface ReportPageController<Name extends string = string> {
  readonly state: ReportState;
  /** Fetches one `_partial` into the given regions */
  refresh(
    partial: string,
    regions: Name[],
    messages: { announce: string; loadError: string }
  ): Promise<void>;
}

export interface ReportPageConfig<Name extends string> {
  selector: string;
  endpoint: string;
  /** Keyed by partial name; each matches an `<IslandRegion name>` on the page */
  regions: Record<Name, IslandRegionConfig>;
  messages: ReportRenderMessages;
  /** Adds page-specific query params, such as income history paging */
  extendParams?: (params: URLSearchParams) => void;
  /** Runs whenever range or period changes, and on init */
  onStateReset?: () => void;
  /** Document-level click handlers, attached once per page visit */
  clickHandlers?: Array<(event: MouseEvent, controller: ReportPageController<Name>) => void>;
}

function getDefaultPeriod(range: ReportRange): string {
  const month = getWorkspaceMonth();
  return range === 'monthly' ? month : month.slice(0, 4);
}

export function resolvePeriodLabel(range: ReportRange, period: string): string {
  if (range === 'yearly') return period;
  const [year, month] = period.split('-').map(Number);
  if (!year || !month || month < 1 || month > 12) return period;
  return new Date(year, month - 1, 1).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });
}

/** Converts the period to the new range: '2024-02' -> '2024', or '2024' -> '2024-<current month>' */
export function convertPeriodForRange(range: ReportRange, period: string): string {
  if (range === 'yearly') return period.split('-')[0];
  return `${period}-${getWorkspaceMonth().slice(5, 7)}`;
}

function getActiveCurrencyFromCookie(): Currency | null {
  const match = document.cookie.match(/(?:^|;\s*)activeCurrency=([^;]*)/);
  const value = match?.[1];
  return value && isValidCurrency(value) ? value : null;
}

function readStateFromUrl(): Partial<ReportState> {
  const url = new URL(window.location.href);
  const range = url.searchParams.get('range');
  const period = url.searchParams.get('period');
  const state: Partial<ReportState> = {};
  if (range === 'monthly' || range === 'yearly') state.range = range;
  if (period) state.period = period;
  return state;
}

export function createReportPage<Name extends string>(
  config: ReportPageConfig<Name>
): ReportPageController<Name> {
  const state: ReportState = {
    range: 'monthly',
    period: getDefaultPeriod('monthly'),
    currency: 'IDR',
  };
  const contentRegions = Object.keys(config.regions) as Name[];
  let islands: IslandGroup<Name | 'selector'> | null = null;
  let listenersAttached = false;
  // The selector lists monthly or yearly periods, so a range change re-renders it before the data
  let selectorStale = false;

  function buildParams(): URLSearchParams {
    const params = new URLSearchParams();
    params.set('range', state.range);
    params.set('period', state.period);
    config.extendParams?.(params);
    return params;
  }

  async function refresh(
    partial: string,
    regions: Name[],
    messages: { announce: string; loadError: string }
  ): Promise<void> {
    if (!islands) return;
    try {
      const result = await islands.refresh(buildParams(), { regions, partial });
      if (result.status === 'rendered') announceToScreenReader(messages.announce);
    } catch (error) {
      console.error('Error fetching report data:', error);
      addToast(messages.loadError, 'error');
    }
  }

  /** Resolves false when a newer reload took the selector over. */
  async function refreshSelector(group: IslandGroup<Name | 'selector'>): Promise<boolean> {
    try {
      const result = await group.refresh(buildParams(), {
        regions: ['selector'],
        partial: 'selector',
      });
      if (result.status === 'superseded') return false;
      selectorStale = false;
      // Once for both copies of the header slot: wire their navigators and the ReportSelector script
      requestAnimationFrame(() => {
        if (document.querySelector('[data-island-region="selector"] [data-period-navigator]')) {
          initPeriodNavigator();
        }
        document.dispatchEvent(new CustomEvent('astro:page-load'));
      });
    } catch (error) {
      // The data still loads with the old selector, as before the island group
      console.error('Error fetching selector:', error);
    }
    return true;
  }

  async function reload(): Promise<void> {
    const group = islands;
    if (!group) return;
    if (selectorStale && !(await refreshSelector(group))) return;
    const rangeLabel = state.range === 'monthly' ? 'Monthly' : 'Yearly';
    await refresh('all', contentRegions, {
      announce: `${rangeLabel} ${config.messages.updated}`,
      loadError: config.messages.loadError,
    });
  }

  function syncUrlAndSubtitle(): void {
    window.history.replaceState(
      {},
      '',
      buildReportUrl(window.location.pathname, { range: state.range, period: state.period })
    );
    const subtitle = document.querySelector('[data-header-subtitle]');
    if (subtitle) subtitle.textContent = resolvePeriodLabel(state.range, state.period);
  }

  const controller: ReportPageController<Name> = { state, refresh };

  function handleRangeChange(event: Event): void {
    state.range = (event as CustomEvent<{ range: ReportRange }>).detail.range;
    state.period = convertPeriodForRange(state.range, state.period);
    selectorStale = true;
    config.onStateReset?.();
    syncUrlAndSubtitle();
    void reload();
  }

  function handlePeriodChange(event: Event): void {
    state.period = (event as CustomEvent<{ period: string }>).detail.period;
    config.onStateReset?.();
    syncUrlAndSubtitle();
    void reload();
  }

  const clickHandlers = (config.clickHandlers ?? []).map(
    (handler) => (event: MouseEvent) => handler(event, controller)
  );

  function attachListeners(): void {
    window.addEventListener('reportRangeChange', handleRangeChange);
    window.addEventListener('reportPeriodChange', handlePeriodChange);
    clickHandlers.forEach((handler) => document.addEventListener('click', handler));
    listenersAttached = true;
  }

  function detach(): void {
    window.removeEventListener('reportRangeChange', handleRangeChange);
    window.removeEventListener('reportPeriodChange', handlePeriodChange);
    clickHandlers.forEach((handler) => document.removeEventListener('click', handler));
    listenersAttached = false;
    islands?.abort();
    islands = null;
    selectorStale = false;
  }

  function init(): void {
    const root = document.querySelector<HTMLElement>(config.selector);
    if (!root) return;

    const urlState = readStateFromUrl();

    if (urlState.range) {
      state.range = urlState.range;
    } else {
      document.querySelectorAll('[data-range]').forEach((btn) => {
        if (btn.getAttribute('aria-pressed') === 'true') {
          state.range = btn.getAttribute('data-range') as ReportRange;
        }
      });
    }

    if (urlState.period) {
      state.period = urlState.period;
    } else {
      const periodInput = document.querySelector<HTMLInputElement>('[data-period-input]');
      if (periodInput?.value) state.period = periodInput.value;
    }

    const cookieCurrency = getActiveCurrencyFromCookie();
    if (cookieCurrency) {
      state.currency = cookieCurrency;
    } else {
      const containerCurrency = document
        .querySelector('[data-current-currency]')
        ?.getAttribute('data-current-currency');
      if (containerCurrency && isValidCurrency(containerCurrency)) {
        state.currency = containerCurrency;
      }
    }

    // The selector's synthetic astro:page-load runs init again; keep the group and its requests
    islands ??= createIslandGroup<Name | 'selector'>({
      endpoint: root.dataset.apiEndpoint || config.endpoint,
      regions: { ...config.regions, selector: { busy: false, render: renderReportRegion } },
      currency: () => state.currency,
    });

    config.onStateReset?.();
    const subtitle = document.querySelector('[data-header-subtitle]');
    if (subtitle) subtitle.textContent = resolvePeriodLabel(state.range, state.period);

    if (!listenersAttached) attachListeners();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
  document.addEventListener('astro:page-load', init);
  document.addEventListener('astro:before-swap', detach);

  return controller;
}

/** Opens the category drill-down modal for `[data-view-details]` buttons in injected partials. */
export function openCategoryDrillDown(event: MouseEvent, controller: ReportPageController): void {
  const btn = (event.target as HTMLElement).closest('[data-view-details]');
  if (!btn) return;

  const categoryId = btn.getAttribute('data-category-id');
  const categoryName = btn.getAttribute('data-category-name');
  if (!categoryId || !categoryName) return;

  const budgetLimit = btn.getAttribute('data-budget-limit');
  document.dispatchEvent(
    new CustomEvent('open-category-drilldown', {
      detail: {
        categoryId,
        categoryName,
        categoryIcon: btn.getAttribute('data-category-icon'),
        categoryColor: btn.getAttribute('data-category-color'),
        spent: parseFloat(btn.getAttribute('data-spent') || '0'),
        budgetLimit: budgetLimit ? parseFloat(budgetLimit) : null,
        period: controller.state.period,
        currency: controller.state.currency,
      },
    })
  );
}
