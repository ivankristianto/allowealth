import { PERIOD_CHANGE_EVENT } from '@/lib/constants/events';
import { getCsrfHeaders } from '@/lib/csrf-client';
import { DEFAULT_CURRENCY, isValidCurrency, type Currency } from '@/lib/constants/currency';
import { setButtonLoading } from '@/lib/client-utils';
import { resumedMessage } from '@/lib/recurring/payment-words';
import type { ResumedRecurringTemplateOutput } from '@/lib/types/recurring';
import { addToast } from '@/lib/stores/toastStore';
import { getWorkspaceMonth } from '@/lib/utils/workspace-time.client';
import {
  clearConfirmError,
  closeConfirmationModal,
  setConfirmLoading,
  showConfirmError,
} from '@/components/molecules/ConfirmationModal.client';
import {
  getOccurrenceActionWarning,
  getOccurrenceDateLabel,
} from '@/components/organisms/recurring-ui';
import { createIslandGroup } from '@/lib/islands/island-group.client';
import { afterOverlayHistory } from '@/lib/ui/overlay-history.client';
import {
  parseRecurringOverviewParams,
  parseTemplateTab,
  writeRecurringOverviewParams,
  type RecurringOverviewParams,
  type RecurringTemplateTab,
} from '@/lib/recurring/overview-params';
import {
  holdPaginationFocus,
  onPaginationHistory,
  pageFromClick,
  renderedPageRange,
} from '@/lib/ui/pagination.client';
import { isRecurringNavView, recurringViewHref } from '@/lib/recurring/view-nav';
import { trackDuplicateWarning } from './duplicate-income-warning.client';
import { bindOccurrenceActions, parseApiError } from './recurring-occurrence-actions.client';

interface RecurringTemplatePrefill {
  name: string;
  type: 'expense' | 'income';
  amount: string;
  currency: string;
  category_id: string;
  account_id: string;
  day_of_month: number;
  start_month: string;
  description?: string;
}

let controller: AbortController | null = null;
let pendingCancelTemplateId: string | null = null;
let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let pageCurrency: Currency = DEFAULT_CURRENCY;

// Every control's value, mirrored in the URL; seeded from the URL on each page load
let state: RecurringOverviewParams = parseRecurringOverviewParams(
  new URLSearchParams(),
  getWorkspaceMonth()
);

type RegionName = 'stats' | 'duplicates' | 'pending' | 'calendar' | 'upcoming' | 'templates';
type OverviewPartial = 'all' | 'month' | 'templates';

const PARTIAL_REGIONS: Record<OverviewPartial, RegionName[]> = {
  all: ['stats', 'duplicates', 'pending', 'calendar', 'upcoming', 'templates'],
  month: ['stats', 'duplicates', 'pending', 'calendar'],
  templates: ['templates'],
};

const islands = createIslandGroup<RegionName>({
  endpoint: '/api/recurring/overview',
  regions: { stats: {}, duplicates: {}, pending: {}, calendar: {}, upcoming: {}, templates: {} },
  currency: () => pageCurrency,
});

function parseMonthToYearMonth(period: string): string | null {
  const match = period.match(/^(\d{2})-(\d{4})$/);
  return match ? `${match[2]}-${match[1]}` : null;
}

function overviewUrl(): URL {
  const url = new URL(window.location.href);
  writeRecurringOverviewParams(url.searchParams, state);
  return url;
}

function updateUrl(entry: 'replace' | 'push' = 'replace'): void {
  const method = entry === 'push' ? 'pushState' : 'replaceState';
  window.history[method](window.history.state, '', overviewUrl());
  syncViewLinks();
}

function openTemplatePage(page: number): void {
  const alreadyAddressed = page === state.page;
  updateUrl();
  state.page = page;
  if (!alreadyAddressed) updateUrl('push');
  void reload('templates', 'Failed to load page');
}

function returnToTemplatePage(page: number): void {
  state.page = page;
  updateUrl();
  void reload('templates', 'Failed to load page');
}

function syncViewLinks(): void {
  const carried = writeRecurringOverviewParams(new URLSearchParams(), state);
  document.querySelectorAll<HTMLAnchorElement>('a[data-recurring-view]').forEach((link) => {
    const view = link.dataset.recurringView;
    if (isRecurringNavView(view)) link.setAttribute('href', recurringViewHref(view, carried));
  });
}

// The server moves a page past the end back to the last page; keep the URL on the page it shows
function syncRenderedPage(): void {
  const list = islands.region('templates');
  if (!list) return;
  const renderedPage = renderedPageRange(list)?.page ?? 1;
  if (renderedPage !== state.page) {
    state.page = renderedPage;
    updateUrl();
  }
}

/** Reloads a set of regions; only the newest reload renders, and only its failure shows a toast. */
async function reload(partial: OverviewPartial, failure: string): Promise<void> {
  const list = islands.region('templates');
  const restoreFocus = list && holdPaginationFocus(list);
  const restoreDuplicateWarning = trackDuplicateWarning();
  try {
    const result = await islands.refresh(
      writeRecurringOverviewParams(new URLSearchParams(), state),
      {
        regions: PARTIAL_REGIONS[partial],
        partial,
      }
    );
    if (result.status === 'superseded') return;
    restoreDuplicateWarning();
    if (partial !== 'templates') applyPendingQueueFilter();
    syncRenderedPage();
    syncCancelledToggle();
  } catch (error) {
    addToast(error instanceof Error ? error.message : failure, 'error');
  }
  restoreFocus?.();
}

function syncPendingFilterButtons(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-pending-filter]').forEach((button) => {
    const isActive = state.pending === button.dataset.pendingFilter;
    button.setAttribute('aria-pressed', String(isActive));
    button.classList.toggle('button-active', isActive);
  });
}

/** Client-side only: the queue already holds both types, and the route renders the same filter. */
function applyPendingQueueFilter(): void {
  document.querySelectorAll<HTMLElement>('[data-occurrence-type]').forEach((item) => {
    const filteredOut = state.pending !== 'all' && item.dataset.occurrenceType !== state.pending;
    item.hidden = filteredOut;
    item.setAttribute('aria-hidden', String(filteredOut));
  });
  const empty = document.querySelector<HTMLElement>('[data-pending-filter-empty]');
  if (empty) {
    const hasMatches = !!document.querySelector('[data-occurrence-type]:not([hidden])');
    empty.hidden = hasMatches;
    document.querySelectorAll<HTMLElement>('[data-pending-rows]').forEach((list) => {
      list.hidden = !hasMatches;
    });
  }
  syncPendingFilterButtons();
}

function syncCancelledToggle(): void {
  const toggle = document.querySelector<HTMLButtonElement>('[data-toggle-cancelled]');
  if (!toggle) return;
  const list = document.querySelector<HTMLElement>(
    '#recurring-template-list-container [data-cancelled-count]'
  );
  const count = Number(list?.dataset.cancelledCount ?? 0);
  const label = toggle.querySelector('[data-cancelled-count-label]');
  if (label) label.textContent = `(${count})`;
  toggle.setAttribute('aria-pressed', String(state.showCancelled));
  toggle.classList.toggle('button-active', state.showCancelled);
  const hide = !state.showCancelled && count === 0;
  if (hide && document.activeElement === toggle) {
    document.querySelector<HTMLButtonElement>('[data-filter-type][aria-pressed="true"]')?.focus();
  }
  toggle.hidden = hide;
}

function syncTemplateTypeButtons(): void {
  document.querySelectorAll<HTMLElement>('[data-filter-type]').forEach((button) => {
    const isActive = button.dataset.filterType === state.type;
    button.classList.toggle('button-active', isActive);
    button.setAttribute('aria-pressed', String(isActive));
  });
}

function showTemplateTab(type: RecurringTemplateTab): void {
  state.type = type;
  state.page = 1;
  syncTemplateTypeButtons();
  updateUrl();
}

function parseTemplatePrefill(root: HTMLElement): RecurringTemplatePrefill | null {
  const raw = root.dataset.convertPrefill;
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as Partial<RecurringTemplatePrefill>;
    if (
      !parsed ||
      (parsed.type !== 'expense' && parsed.type !== 'income') ||
      typeof parsed.name !== 'string' ||
      typeof parsed.amount !== 'string' ||
      typeof parsed.currency !== 'string' ||
      typeof parsed.category_id !== 'string' ||
      typeof parsed.account_id !== 'string' ||
      typeof parsed.start_month !== 'string'
    ) {
      return null;
    }

    const day = Number(parsed.day_of_month);
    if (!Number.isFinite(day) || day < 1 || day > 31) return null;

    return {
      name: parsed.name,
      type: parsed.type,
      amount: parsed.amount,
      currency: parsed.currency,
      category_id: parsed.category_id,
      account_id: parsed.account_id,
      day_of_month: day,
      start_month: parsed.start_month,
      description: typeof parsed.description === 'string' ? parsed.description : undefined,
    };
  } catch {
    return null;
  }
}

function clearConversionQueryParams(): void {
  const url = new URL(window.location.href);
  let changed = false;
  for (const key of [
    'convert',
    'tx_name',
    'tx_type',
    'tx_amount',
    'tx_currency',
    'tx_category_id',
    'tx_account_id',
    'tx_day',
    'tx_start_month',
    'tx_description',
  ]) {
    if (url.searchParams.has(key)) {
      changed = true;
      url.searchParams.delete(key);
    }
  }

  if (changed) {
    window.history.replaceState(window.history.state, '', url.toString());
  }
}

function showDialog(dialog: HTMLDialogElement | null): void {
  if (!dialog) return;
  if (!dialog.open) dialog.showModal();
}

function openCancelModal(templateId: string, templateName: string): void {
  const modal = document.getElementById('recurring-cancel-modal') as HTMLDialogElement | null;
  if (!modal) return;

  pendingCancelTemplateId = templateId;
  const subtitle = modal.querySelector('[data-modal-subtitle]') as HTMLElement | null;
  if (subtitle) {
    subtitle.textContent = `Cancel "${templateName}"?`;
  }

  clearConfirmError(modal.querySelector('[data-confirm-error]') as HTMLElement | null);
  setConfirmLoading(
    modal.querySelector('[data-confirm-action]') as HTMLButtonElement | null,
    false
  );
  showDialog(modal);
}

function actionsTrigger(button: HTMLElement): HTMLButtonElement | null {
  const menuId = button.closest('[popover]')?.id;
  return menuId
    ? document.querySelector<HTMLButtonElement>(`[popovertarget="${CSS.escape(menuId)}"]`)
    : null;
}

async function runTemplateAction(
  action: 'pause' | 'resume',
  button: HTMLElement,
  templateId: string,
  signal: AbortSignal
): Promise<void> {
  const trigger = actionsTrigger(button);
  if (trigger?.disabled) return;
  setButtonLoading(trigger, true);
  try {
    const response = await fetch(`/api/recurring/${templateId}/${action}`, {
      method: 'POST',
      headers: getCsrfHeaders({ Accept: 'application/json' }),
      signal,
    });

    if (!response.ok) {
      const refusal = await parseApiError(response);
      if (response.status === 409) void reload('all', 'Failed to refresh recurring data');
      throw new Error(refusal);
    }

    if (action === 'resume') {
      const { data } = (await response.json()) as { data: ResumedRecurringTemplateOutput };
      addToast(resumedMessage(data.nextPaymentDate, data.missedWhilePaused), 'success');
    } else {
      addToast('Recurring transaction paused', 'success');
    }
    await reload('all', 'Failed to refresh recurring data');
  } finally {
    setButtonLoading(trigger, false);
  }
}

function initRecurringPage(): void {
  controller?.abort();
  controller = new AbortController();
  const { signal } = controller;

  const pageRoot = document.getElementById('recurring-page');
  if (!pageRoot) return;

  state = parseRecurringOverviewParams(
    new URLSearchParams(window.location.search),
    pageRoot.dataset.initialMonth || getWorkspaceMonth()
  );
  const currency = pageRoot.dataset.currency;
  pageCurrency = currency && isValidCurrency(currency) ? currency : DEFAULT_CURRENCY;
  const cancelModal = document.getElementById('recurring-cancel-modal') as HTMLDialogElement | null;

  if (window.location.hash === '#recurring-schedules') {
    const carried = writeRecurringOverviewParams(new URLSearchParams(), state);
    window.history.replaceState(window.history.state, '', location.pathname + location.search);
    void import('astro:transitions/client').then(({ navigate }) =>
      navigate(recurringViewHref('templates', carried), { history: 'replace' })
    );
    return;
  }

  syncRenderedPage();
  applyPendingQueueFilter();
  syncTemplateTypeButtons();
  syncCancelledToggle();
  bindOccurrenceActions({
    signal,
    onMutated: async (successMessage) => {
      await reload('all', 'Failed to refresh recurring data');
      addToast(successMessage, 'success');
    },
    dateLabel: (occurrence, formattedDate) =>
      getOccurrenceDateLabel(occurrence.templateType ?? 'expense', formattedDate),
    notDueWarning: (action, occurrence) =>
      getOccurrenceActionWarning(action, occurrence.templateType ?? 'expense'),
  });

  const templatePrefill = parseTemplatePrefill(pageRoot);
  if (templatePrefill) {
    window.requestAnimationFrame(() => {
      document.dispatchEvent(
        new CustomEvent('open-recurring-template-drawer', {
          detail: { prefill: templatePrefill, source: 'transaction' },
        })
      );
      addToast('Review the pre-filled recurring transaction and save when ready.', 'info');
      clearConversionQueryParams();
    });
  }

  window.addEventListener(
    PERIOD_CHANGE_EVENT,
    ((event: Event) => {
      const detail = (event as CustomEvent<{ period: string }>).detail;
      if (!detail?.period) return;

      const nextMonth = parseMonthToYearMonth(detail.period);
      if (!nextMonth || nextMonth === state.month) return;

      state.month = nextMonth;
      updateUrl();
      void reload('month', 'Failed to load this month');
    }) as EventListener,
    { signal }
  );

  document.addEventListener(
    'click',
    (event) => {
      const target = event.target as HTMLElement;

      const templateActionButton = target.closest('[data-template-action]') as HTMLElement | null;
      if (templateActionButton) {
        const action = templateActionButton.getAttribute('data-template-action');

        if (action === 'edit') {
          const raw = templateActionButton.getAttribute('data-template');
          if (!raw) return;

          try {
            const template = JSON.parse(raw);
            document.dispatchEvent(
              new CustomEvent('edit-recurring-template-drawer', { detail: template })
            );
          } catch {
            addToast('Invalid data', 'error');
          }
          return;
        }

        const templateId = templateActionButton.getAttribute('data-template-id');
        if (!templateId) return;

        if (action === 'pause' || action === 'resume') {
          void runTemplateAction(action, templateActionButton, templateId, signal).catch(
            (error) => {
              if (error instanceof Error && error.name === 'AbortError') return;
              const unreachable = error instanceof TypeError;
              addToast(
                unreachable
                  ? 'Could not reach the server. Try again.'
                  : error instanceof Error
                    ? error.message
                    : 'Action failed',
                'error'
              );
            }
          );
          return;
        }

        if (action === 'cancel') {
          const templateName =
            templateActionButton.getAttribute('data-template-name') || 'this template';
          openCancelModal(templateId, templateName);
        }
      }
    },
    { signal }
  );

  const cancelModalCancelButton = cancelModal?.querySelector(
    '[data-confirm-cancel]'
  ) as HTMLButtonElement | null;
  cancelModalCancelButton?.addEventListener(
    'click',
    () => {
      closeConfirmationModal(cancelModal);
      pendingCancelTemplateId = null;
    },
    { signal }
  );

  const cancelModalConfirmButton = cancelModal?.querySelector(
    '[data-confirm-action]'
  ) as HTMLButtonElement | null;
  const cancelModalError = cancelModal?.querySelector('[data-confirm-error]') as HTMLElement | null;

  cancelModalConfirmButton?.addEventListener(
    'click',
    async () => {
      if (!pendingCancelTemplateId) return;

      setConfirmLoading(cancelModalConfirmButton, true);
      clearConfirmError(cancelModalError);

      try {
        const response = await fetch(`/api/recurring/${pendingCancelTemplateId}/cancel`, {
          method: 'POST',
          headers: getCsrfHeaders({ Accept: 'application/json' }),
          signal,
        });

        if (!response.ok) {
          throw new Error(await parseApiError(response));
        }

        closeConfirmationModal(cancelModal);
        pendingCancelTemplateId = null;
        await reload('all', 'Failed to refresh recurring data');
        addToast('Recurring transaction cancelled', 'success');
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return;
        showConfirmError(
          cancelModalError,
          error instanceof Error ? error.message : 'Failed to cancel recurring transaction'
        );
        addToast(
          error instanceof Error ? error.message : 'Failed to cancel recurring transaction',
          'error'
        );
      } finally {
        setConfirmLoading(cancelModalConfirmButton, false);
      }
    },
    { signal }
  );

  document.addEventListener(
    'click',
    (event) => {
      const button = (event.target as HTMLElement).closest<HTMLElement>('[data-pending-filter]');
      const requested = button?.dataset.pendingFilter;
      if (requested !== 'all' && requested !== 'income' && requested !== 'expense') return;

      state.pending = requested;
      applyPendingQueueFilter();
      updateUrl();
    },
    { signal }
  );

  document.addEventListener(
    'click',
    (event) => {
      const filterButton = (event.target as HTMLElement).closest<HTMLElement>('[data-filter-type]');
      if (!filterButton) return;

      const type = parseTemplateTab(filterButton.dataset.filterType);
      if (type === state.type) return;

      showTemplateTab(type);
      void reload('templates', 'Failed to filter recurring transactions');
    },
    { signal }
  );

  document.addEventListener(
    'click',
    async (event) => {
      const target = event.target as HTMLElement;
      const toggle = target.closest('[data-toggle-cancelled]');
      const emptyStateAction = target.closest('[data-show-cancelled]');
      if (!toggle && !emptyStateAction) return;

      state.showCancelled = toggle ? !state.showCancelled : true;
      state.page = 1;
      updateUrl();
      syncCancelledToggle();
      await reload('templates', 'Failed to filter recurring transactions');
      if (emptyStateAction && !signal.aborted) {
        document.querySelector<HTMLButtonElement>('[data-toggle-cancelled]')?.focus();
      }
    },
    { signal }
  );

  document.addEventListener(
    'input',
    (event) => {
      const target = event.target as HTMLElement;
      if (!target.matches('[data-template-search]')) return;

      const input = target as HTMLInputElement;
      if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
      searchDebounceTimer = setTimeout(() => {
        const search = input.value.trim();
        if (search === state.search) return;
        state.search = search;
        state.page = 1;
        updateUrl();
        void reload('templates', 'Failed to search recurring transactions');
      }, 300);
    },
    { signal }
  );

  const templateList = islands.region('templates');
  if (templateList) {
    templateList.addEventListener(
      'click',
      (event) => {
        const page = pageFromClick(event, templateList);
        if (page) openTemplatePage(page);
      },
      { signal }
    );
    const stopPaginationHistory = onPaginationHistory({
      currentUrl: overviewUrl,
      currentPage: () => state.page,
      show: returnToTemplatePage,
    });
    signal.addEventListener('abort', stopPaginationHistory, { once: true });
  }

  window.addEventListener(
    'recurring:templates-updated',
    async (event) => {
      // A saved template opens its own tab, so an expense saved from Income is not out of sight
      const saved = (event as CustomEvent<{ type?: string } | null>).detail?.type;
      if ((saved === 'income' || saved === 'expense') && saved !== state.type) {
        // The drawer steps back off its history entry as it closes, which would undo the URL
        await afterOverlayHistory();
        if (signal.aborted) return;
        // A search left over from the other tab could hide the template just saved
        state.search = '';
        const search = document.querySelector<HTMLInputElement>('[data-template-search]');
        if (search) search.value = '';
        showTemplateTab(saved);
      }
      void reload('all', 'Failed to refresh recurring data');
    },
    { signal }
  );
  document.addEventListener(
    'transactions-changed',
    () => void reload('all', 'Failed to refresh recurring data'),
    { signal }
  );
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initRecurringPage);
} else {
  initRecurringPage();
}

document.addEventListener('astro:page-load', initRecurringPage);
document.addEventListener('astro:before-swap', () => {
  controller?.abort();
  controller = null;
  islands.abort();
  if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
});
