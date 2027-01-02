/**
 * The single account page: month changes, the Transactions / Balance history switch,
 * the account actions (update balance, edit, deactivate) and the transfer-ownership dialog.
 */

import { PERIOD_CHANGE_EVENT } from '@/lib/constants/events';
import { onPageReady } from '@/lib/page-lifecycle.client';
import { getWorkspaceMonth } from '@/lib/utils/workspace-time.client';
import { accountActionEvent } from '@/components/molecules/AccountRowActions.client';
import { pageQueryFor } from './accounts-page-query';
import { initTransactionRowActions } from './TransactionRowActions.client';

/** Every figure here moves with a transaction, so a change reloads the page in place. */
function reloadPage(): void {
  void import('astro:transitions/client').then(({ navigate }) =>
    navigate(`${window.location.pathname}${window.location.search}`, { history: 'replace' })
  );
}

function showTab(root: HTMLElement, tabId: string): void {
  root.querySelectorAll<HTMLButtonElement>('[data-tab-btn]').forEach((button) => {
    const isActive = button.dataset.tabBtn === tabId;
    button.setAttribute('aria-selected', String(isActive));
    button.tabIndex = isActive ? 0 : -1;
  });
  root.querySelectorAll<HTMLElement>('[data-tab-panel]').forEach((panel) => {
    panel.hidden = panel.dataset.tabPanel !== tabId;
  });
}

function chooseTab(root: HTMLElement, tabId: string): void {
  showTab(root, tabId);
  const url = new URL(window.location.href);
  if (tabId === 'balance-history') url.searchParams.set('tab', tabId);
  else url.searchParams.delete('tab');
  window.history.replaceState(window.history.state, '', url);
}

async function transferOwnership(dialog: HTMLDialogElement): Promise<void> {
  const select = dialog.querySelector<HTMLSelectElement>('[data-transfer-owner-select]');
  const button = dialog.querySelector<HTMLButtonElement>('[data-transfer-owner-btn]');
  if (!select || !button) return;
  const { csrfFetch } = await import('@/lib/csrf-client');
  const { addToast } = await import('@/lib/stores/toastStore');
  button.disabled = true;
  try {
    const response = await csrfFetch(`/api/accounts/${select.dataset.accountId}/transfer-owner`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ owner_user_id: select.value }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result?.error?.message || 'Transfer failed');
    addToast('Ownership transferred', 'success');
    dialog.close();
    window.location.reload();
  } catch (error) {
    addToast(error instanceof Error ? error.message : 'Transfer failed', 'error');
    button.disabled = false;
  }
}

export function initAccountDetailPage(): void {
  onPageReady((signal) => {
    const page = document.querySelector<HTMLElement>('[data-account-detail]');
    if (!page) return;

    page.querySelector('[data-account-tabs]')?.addEventListener(
      'keydown',
      (event: Event) => {
        if (!(event instanceof KeyboardEvent)) return;
        const current =
          event.target instanceof HTMLElement ? event.target.closest('[data-tab-btn]') : null;
        if (!current || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        const tabs = [...page.querySelectorAll<HTMLButtonElement>('[data-tab-btn]')];
        const target =
          event.key === 'Home'
            ? tabs[0]
            : event.key === 'End'
              ? tabs.at(-1)
              : tabs.find((tab) => tab !== current);
        if (!target?.dataset.tabBtn) return;
        event.preventDefault();
        chooseTab(page, target.dataset.tabBtn);
        target.focus();
      },
      { signal }
    );

    initTransactionRowActions(signal, {
      onDeleted: reloadPage,
      onSwipeSettled: (_transactionId, error) => {
        if (!error) reloadPage();
      },
      announce: (message) => {
        const live = document.getElementById('account-ledger-live');
        if (live) live.textContent = message;
      },
    });
    // The drawer saved an edit, a duplicate or a new transaction
    document.addEventListener('transactions-changed', reloadPage, { signal });

    // A month is a different snapshot of every figure here, so the page loads it whole;
    // a soft navigation keeps the nav progress cue on screen while it does
    window.addEventListener(
      PERIOD_CHANGE_EVENT,
      (event) => {
        const period = (event as CustomEvent<{ period?: string }>).detail?.period;
        if (!period || !/^\d{4}-\d{2}$/.test(period)) return;
        const query = pageQueryFor(
          period,
          new URLSearchParams(window.location.search),
          getWorkspaceMonth()
        );
        const search = query.toString();
        void import('astro:transitions/client').then(({ navigate }) =>
          navigate(`${window.location.pathname}${search ? `?${search}` : ''}`)
        );
      },
      { signal }
    );

    document.addEventListener(
      'click',
      (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const tabButton = target?.closest<HTMLButtonElement>('[data-tab-btn], [data-tab-target]');
        if (tabButton) {
          const tabId = tabButton.dataset.tabBtn || tabButton.dataset.tabTarget;
          if (tabId) chooseTab(page, tabId);
          if (tabButton.dataset.tabTarget) {
            page.querySelector<HTMLButtonElement>('[data-tab-btn][aria-selected="true"]')?.focus();
          }
          return;
        }
        const actionButton = target?.closest<HTMLElement>(
          '[data-update-value-account], [data-edit-account], [data-close-account]'
        );
        const action = actionButton ? accountActionEvent(actionButton) : null;
        if (action) {
          event.preventDefault();
          document.dispatchEvent(new CustomEvent(action.name, { detail: action.detail }));
          return;
        }
        if (target?.closest('[data-transfer-owner-btn]')) {
          const dialog = target.closest<HTMLDialogElement>('dialog');
          if (dialog) void transferOwnership(dialog);
        }
      },
      { signal }
    );

    document.addEventListener(
      'change',
      (event) => {
        const select = event.target instanceof HTMLSelectElement ? event.target : null;
        if (!select?.matches('[data-transfer-owner-select]')) return;
        const button = select
          .closest('dialog')
          ?.querySelector<HTMLButtonElement>('[data-transfer-owner-btn]');
        if (button) button.disabled = select.value === select.dataset.currentOwner;
      },
      { signal }
    );
  });
}
