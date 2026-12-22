/**
 * Shared controller for the overview, expenses and income report pages.
 * Each page names its island regions and copy; state, URL and the selector live here.
 */

import { announceToScreenReader, renderReportRegion } from './ReportsRenderer.client';
import { setActiveCurrencyCookie } from '@/components/atoms/CurrencySwitcher.client';
import { confirmReportSelector } from '@/lib/reporting/report-selector.client';
import { formatPeriodLabel } from '@/lib/utils/date';
import {
  createIslandGroup,
  type IslandGroup,
  type IslandRegionConfig,
} from '@/lib/islands/island-group.client';
import { buildReportUrl } from '@/lib/reporting/report-state';
import { addToast } from '@/lib/stores/toastStore';
import { getWorkspaceMonth } from '@/lib/utils/workspace-time.client';
import { isValidCurrency, type Currency } from '@/lib/constants/currency';
import { pageHref, REPORT_HISTORY_PAGE_PARAM } from '@/lib/ui/pagination';
import { holdPaginationFocus } from '@/lib/ui/pagination.client';
import { onPageHistoryPop } from '@/lib/ui/overlay-history.client';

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
  remember(): void;
  /** Fetches one `_partial` into the given regions */
  refresh(
    partial: string,
    regions: Name[],
    messages: { announce: string; loadError: string },
    query?: Record<string, string>,
    options?: { historyPage?: number }
  ): Promise<void>;
}

export interface ReportPageConfig<Name extends string> {
  selector: string;
  endpoint: string;
  /** Keyed by partial name; each matches an `<IslandRegion name>` on the page */
  regions: Record<Name, IslandRegionConfig>;
  messages: ReportRenderMessages;
  /** Document-level click handlers, attached once per page visit */
  clickHandlers?: Array<(event: MouseEvent, controller: ReportPageController<Name>) => void>;
}

export function resolvePeriodLabel(range: ReportRange, period: string): string {
  return range === 'yearly' ? period : formatPeriodLabel(period);
}

export function convertPeriodForRange(range: ReportRange, period: string): string {
  return range === 'yearly' ? period.split('-')[0] : `${period}-${getWorkspaceMonth().slice(5, 7)}`;
}

type ReportSnapshot = { state: ReportState; regions: Record<string, string> };

export function createReportPage<Name extends string>(
  config: ReportPageConfig<Name>
): ReportPageController<Name> {
  const state: ReportState = {
    range: 'monthly',
    period: getWorkspaceMonth(),
    currency: 'IDR',
  };
  const names = Object.keys(config.regions) as Name[];
  const snapshots = new Map<number, ReportSnapshot>();
  const lastPeriod: Partial<Record<ReportRange, string>> = {};
  let scope = '';
  let historySequence = 0;
  let activeHistoryEntry = 0;
  let root: HTMLElement | null = null;
  let islands: IslandGroup<Name> | null = null;
  let pending: ReportState | null = null;
  let failed: ReportState | null = null;
  let requestCurrency: Currency = state.currency;
  let stopHistoryListener: (() => void) | undefined;

  function makeParams(selection: ReportState): URLSearchParams {
    const params = new URLSearchParams({ range: selection.range, period: selection.period });
    if (root?.dataset.currentUserId) params.set('user_id', root.dataset.currentUserId);
    return params;
  }

  function currentUrl(selection: ReportState): URL {
    const url = new URL(window.location.href);
    url.searchParams.set('range', selection.range);
    url.searchParams.set('period', selection.period);
    url.searchParams.set('currency', selection.currency);
    return url;
  }

  function remember(): void {
    const key = window.history.state?.reportEntry;
    if (typeof key !== 'number') return;
    snapshots.delete(key);
    snapshots.set(key, {
      state: { ...state },
      regions: Object.fromEntries(
        names.map((name) => [name, islands?.region(name)?.innerHTML ?? ''])
      ),
    });
    if (snapshots.size > 16) {
      const oldest = snapshots.keys().next().value;
      if (oldest !== undefined) snapshots.delete(oldest);
    }
  }

  function pushHistoryEntry(historyPage = 1): void {
    activeHistoryEntry = ++historySequence;
    window.history.pushState(
      { ...window.history.state, reportScope: scope, reportEntry: activeHistoryEntry },
      '',
      pageHref(currentUrl(state), historyPage, REPORT_HISTORY_PAGE_PARAM)
    );
  }

  function setError(message?: string): void {
    const error = root?.querySelector<HTMLElement>('[data-report-update-error]');
    if (!error) return;
    error.hidden = !message;
    const text = error.querySelector('[data-report-error-message]');
    if (text) text.textContent = message ?? '';
  }

  function commitSelection(selection: ReportState): void {
    Object.assign(state, selection);
    lastPeriod[state.range] = state.period;
    confirmReportSelector(state);
    if (root) {
      root.dataset.currentCurrency = state.currency;
      root.dataset.currentPeriod = state.period;
      root.dataset.currentRange = state.range;
    }
    const subtitle = document.querySelector('[data-header-subtitle]');
    if (subtitle) subtitle.textContent = resolvePeriodLabel(state.range, state.period);
    root?.querySelectorAll<HTMLAnchorElement>('nav[aria-label="Breadcrumb"] a').forEach((link) => {
      const url = new URL(link.href);
      if (['/reports', '/reports/expenses', '/reports/members'].includes(url.pathname)) {
        link.href = buildReportUrl(url.pathname, state);
      }
    });
    for (const button of document.querySelectorAll<HTMLElement>(
      '[data-report-currency] [role="radio"]'
    )) {
      const active = button.dataset.currencyValue === state.currency;
      button.setAttribute('aria-checked', String(active));
      for (const name of ['bg-accent', 'text-on-accent', 'shadow-sm']) {
        button.classList.toggle(name, active);
      }
      button.tabIndex = active ? 0 : -1;
      button.classList.toggle('text-ink', !active);
    }
  }

  async function refresh(
    partial: string,
    regions: Name[],
    messages: { announce: string; loadError: string },
    query?: Record<string, string>,
    options?: { historyPage?: number }
  ): Promise<void> {
    if (!islands || pending) return;
    try {
      requestCurrency = state.currency;
      const params = makeParams(state);
      for (const [key, value] of Object.entries(query ?? {})) params.set(key, value);
      const result = await islands.refresh(params, { regions, partial });
      if (result.status === 'rendered') {
        if (options?.historyPage) pushHistoryEntry(options.historyPage);
        remember();
        announceToScreenReader(messages.announce);
      }
    } catch {
      addToast(messages.loadError, 'error');
    }
  }

  async function request(selection: ReportState): Promise<void> {
    const group = islands;
    if (!group) return;
    failed = null;
    setError();
    if (
      selection.range === state.range &&
      selection.period === state.period &&
      selection.currency === state.currency
    ) {
      pending = null;
      group.abort();
      return;
    }
    pending = selection;
    requestCurrency = selection.currency;
    try {
      const result = await group.refresh(makeParams(selection));
      if (result.status !== 'rendered' || pending !== selection) return;
      const currencyChanged = state.currency !== selection.currency;
      pending = null;
      commitSelection(selection);
      if (currencyChanged) setActiveCurrencyCookie(state.currency);
      pushHistoryEntry();
      root?.querySelectorAll('[data-report-unavailable]').forEach((element) => element.remove());
      remember();
      announceToScreenReader(
        `${resolvePeriodLabel(state.range, state.period)}, ${state.currency}: ${config.messages.updated}`
      );
    } catch {
      if (pending !== selection) return;
      pending = null;
      failed = selection;
      setError(
        `${config.messages.loadError} Still showing ${resolvePeriodLabel(state.range, state.period)} in ${state.currency}.`
      );
    }
  }

  const controller: ReportPageController<Name> = { state, remember, refresh };

  function handleRangeChange(event: Event): void {
    const range = (event as CustomEvent<{ range: ReportRange }>).detail.range;
    if (range !== 'monthly' && range !== 'yearly') return;
    const selector = document.querySelector<HTMLElement>('[data-report-selector]');
    const list: { key: string }[] = JSON.parse(
      (range === 'yearly' ? selector?.dataset.yearlyPeriods : selector?.dataset.monthlyPeriods) ??
        '[]'
    );
    const preferred = lastPeriod[range] ?? convertPeriodForRange(range, state.period);
    const period =
      list.length > 0 && !list.some(({ key }) => key === preferred) ? list[0].key : preferred;
    void request({ ...state, range, period });
  }

  function handlePeriodChange(event: Event): void {
    const period = (event as CustomEvent<{ period: string }>).detail.period;
    void request({ ...state, period });
  }

  function handleCurrencyChange(event: Event): void {
    const { currency } = (event as CustomEvent<{ currency: string }>).detail;
    if (!isValidCurrency(currency)) return;
    event.preventDefault();
    void request({ ...state, currency });
  }

  function handlePopState(event: PopStateEvent, closeOverlay?: () => void): void {
    if (event.state?.reportScope !== scope || !islands) return;
    event.stopImmediatePropagation();
    if (event.state.reportEntry === activeHistoryEntry) return;
    closeOverlay?.();
    const snapshot = snapshots.get(event.state.reportEntry);
    if (!snapshot) {
      window.location.reload();
      return;
    }
    islands.abort();
    activeHistoryEntry = event.state.reportEntry;
    const currencyChanged = state.currency !== snapshot.state.currency;
    pending = null;
    failed = null;
    setError();
    const restoreFocus = root && holdPaginationFocus(root);
    for (const name of names) {
      const region = islands.region(name);
      if (region)
        (config.regions[name].render ?? renderReportRegion)(region, snapshot.regions[name]);
    }
    commitSelection(snapshot.state);
    restoreFocus?.();
    if (currencyChanged) setActiveCurrencyCookie(state.currency);
    announceToScreenReader(
      `${resolvePeriodLabel(state.range, state.period)}, ${state.currency}: ${config.messages.updated}`
    );
  }

  function handleClick(event: MouseEvent): void {
    const target = event.target as HTMLElement;
    if (target.closest('[data-report-retry]') && failed) {
      const selection = failed;
      const triggers = document.querySelectorAll<HTMLElement>(
        '[data-period-range]:not([hidden]) [data-period-trigger]'
      );
      Array.from(triggers)
        .find((button) => button.getClientRects().length > 0)
        ?.focus();
      void request(selection);
      return;
    }
    for (const handler of config.clickHandlers ?? []) handler(event, controller);
  }

  function detach(): void {
    window.removeEventListener('reportRangeChange', handleRangeChange);
    window.removeEventListener('reportPeriodChange', handlePeriodChange);
    window.removeEventListener('currency:request', handleCurrencyChange);
    stopHistoryListener?.();
    stopHistoryListener = undefined;
    document.removeEventListener('click', handleClick, true);
    islands?.abort();
    islands = null;
    root = null;
    pending = null;
    failed = null;
    snapshots.clear();
    delete lastPeriod.monthly;
    delete lastPeriod.yearly;
  }

  function init(): void {
    const element = document.querySelector<HTMLElement>(config.selector);
    if (!element || element === root) return;
    root = element;
    const url = new URL(window.location.href);
    const range = root.dataset.currentRange ?? url.searchParams.get('range');
    const period =
      root.dataset.currentPeriod ?? url.searchParams.get('period') ?? getWorkspaceMonth();
    const currency = root.dataset.currentCurrency;
    scope = Math.random().toString(36).slice(2);
    islands = createIslandGroup<Name>({
      endpoint: root.dataset.apiEndpoint || config.endpoint,
      regions: config.regions,
      currency: () => requestCurrency,
      requireAll: true,
      root,
    });
    commitSelection({
      range: range === 'yearly' ? 'yearly' : 'monthly',
      period,
      currency: currency && isValidCurrency(currency) ? currency : 'IDR',
    });
    activeHistoryEntry = ++historySequence;
    window.history.replaceState(
      { ...window.history.state, reportScope: scope, reportEntry: activeHistoryEntry },
      '',
      currentUrl(state)
    );
    remember();
    window.addEventListener('reportRangeChange', handleRangeChange);
    window.addEventListener('reportPeriodChange', handlePeriodChange);
    window.addEventListener('currency:request', handleCurrencyChange);
    stopHistoryListener = onPageHistoryPop(handlePopState);
    document.addEventListener('click', handleClick, true);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
  document.addEventListener('astro:page-load', init);
  document.addEventListener('astro:before-swap', detach);
  return controller;
}

/** Opens the category drill-down modal for `[data-view-details]` buttons in injected partials. */
export function openCategoryDrillDown(event: MouseEvent, controller: ReportPageController): void {
  const btn = (event.target as HTMLElement).closest<HTMLElement>('[data-view-details]');
  if (!btn) return;

  const categoryId = btn.getAttribute('data-category-id');
  const categoryName = btn.getAttribute('data-category-name');
  if (!categoryId || !categoryName) return;

  const budgetLimit = btn.dataset.budgetLimit || null;
  document.dispatchEvent(
    new CustomEvent('open-category-drilldown', {
      detail: {
        categoryId,
        categoryName,
        categoryIcon: btn.getAttribute('data-category-icon'),
        categoryColor: btn.getAttribute('data-category-color'),
        spent: btn.dataset.spent ?? '0',
        budgetLimit,
        userId:
          btn.closest<HTMLElement>('[data-current-user-id]')?.dataset.currentUserId || undefined,
        categoryType: btn.getAttribute('data-category-type') ?? undefined,
        period: controller.state.period,
        currency: controller.state.currency,
      },
    })
  );
}
