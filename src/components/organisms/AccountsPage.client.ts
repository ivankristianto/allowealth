/**
 * The accounts page's island group: a month change reloads the notice, strip, list, menu and
 * reconciliation in place, with the old rows dimmed and stale responses dropped.
 */

import { PERIOD_CHANGE_EVENT } from '@/lib/constants/events';
import { setButtonLoading } from '@/lib/client-utils';
import { sanitizeHtmlFragment } from '@/lib/dom/sanitize-fragment';
import { fetchPartial, PartialRequestError } from '@/lib/islands/fetch-partial.client';
import { createIslandGroup } from '@/lib/islands/island-group.client';
import { onPageReady } from '@/lib/page-lifecycle.client';
import { addToast } from '@/lib/stores/toastStore';
import { getWorkspaceMonth } from '@/lib/utils/workspace-time.client';
import { reapplyAccountSearch } from './AccountSearch.client';
import { closeAccountPanel, syncAccountPanel } from '@/components/molecules/AccountRowPanel.client';
import { ACCOUNTS_CHANGED, announceAccountsChanged } from '@/lib/accounts/accounts-changed.client';
import { pageQueryFor, requestQueryFor } from './accounts-page-query';

const islands = createIslandGroup({
  endpoint: '/api/accounts',
  regions: {
    notice: {},
    summary: {},
    checks: {},
    list: {},
    // The menu and the dialog stay usable while the month loads
    actions: { busy: false },
    reconciliation: { busy: false },
  },
  // Balances are listed in each account's own currency; the switcher doesn't apply here
  currency: () => 'IDR',
});

const PERIOD_KEYS = ['year', 'month'] as const;

function syncFilterControls(pageQuery: URLSearchParams): void {
  document.querySelectorAll<HTMLAnchorElement>('[data-filter-link]').forEach((link) => {
    const url = new URL(link.href, window.location.origin);
    for (const key of PERIOD_KEYS) {
      const value = pageQuery.get(key);
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    link.href = `${url.pathname}${url.search}`;
  });
  document.querySelectorAll<HTMLFormElement>('[data-account-filter-form]').forEach((form) => {
    for (const key of PERIOD_KEYS) {
      form.querySelectorAll(`[data-filter-carried="${key}"]`).forEach((input) => input.remove());
      const value = pageQuery.get(key);
      if (!value) continue;
      const input = document.createElement('input');
      input.type = 'hidden';
      input.name = key;
      input.value = value;
      input.dataset.filterCarried = key;
      form.prepend(input);
    }
  });
}

function omitEmptyOwner(event: FormDataEvent): void {
  if (!(event.target as Element).matches('[data-account-filter-form]')) return;
  if (!event.formData.get('user_id')) event.formData.delete('user_id');
}

async function showMonth(period: string): Promise<void> {
  const pageQuery = pageQueryFor(
    period,
    new URLSearchParams(window.location.search),
    getWorkspaceMonth()
  );
  const search = pageQuery.toString();
  window.history.replaceState(
    window.history.state,
    '',
    search ? `/accounts?${search}` : '/accounts'
  );
  syncFilterControls(pageQuery);
  try {
    const result = await islands.refresh(requestQueryFor(pageQuery));
    if (result.status === 'rendered') {
      reapplyAccountSearch();
      // Its rows were swapped, so the panel would show the last month's figures
      closeAccountPanel({ restoreFocus: false });
    }
  } catch {
    // The URL and controls already show the new month; load it whole rather than leave old rows
    addToast("Couldn't refresh in place. Loading the month again.", 'error');
    const { navigate } = await import('astro:transitions/client');
    void navigate(search ? `/accounts?${search}` : '/accounts');
  }
}

async function reloadInPlace(): Promise<void> {
  try {
    const result = await islands.refresh(
      requestQueryFor(new URLSearchParams(window.location.search))
    );
    if (result.status === 'rendered') {
      reapplyAccountSearch();
      syncAccountPanel();
    }
  } catch {
    addToast("Couldn't refresh in place. Loading the page again.", 'error');
    window.location.reload();
  }
}

async function loadBondDetails(accountId: string): Promise<HTMLDialogElement> {
  const html = await fetchPartial('/api/schedule/terms', { params: { account_id: accountId } });
  const dialog = sanitizeHtmlFragment(html).querySelector('dialog');
  if (!dialog) throw new Error('The response has no dialog');
  document.getElementById(dialog.id)?.remove();
  document.body.append(dialog);
  return dialog;
}

async function editBondDetails(button: HTMLButtonElement, signal: AbortSignal): Promise<void> {
  const problem = button
    .closest('[data-bond-extra]')
    ?.querySelector<HTMLElement>('[data-bond-problem]');
  if (problem) problem.hidden = true;
  setButtonLoading(button, true);
  try {
    const [{ attachTermsForm }, dialog] = await Promise.all([
      import('./ScheduleTerms.client'),
      loadBondDetails(button.dataset.bondDetails ?? ''),
    ]);
    setButtonLoading(button, false);
    if (signal.aborted || !button.checkVisibility()) return;
    button.closest('dialog')?.close();
    const saved = () => {
      dialog.close();
      addToast('Bond details saved', 'success');
      announceAccountsChanged();
    };
    attachTermsForm(dialog, saved, signal)?.open(
      button,
      dialog.dataset.scheduleTerms,
      button.dataset.bondFocus
    );
  } catch (error) {
    setButtonLoading(button, false);
    if (!problem) return;
    problem.textContent =
      error instanceof PartialRequestError
        ? error.message
        : 'The bond details could not be loaded. Check your connection and try again.';
    problem.hidden = false;
  }
}

export function initAccountsPage(): void {
  onPageReady((signal) => {
    if (!document.getElementById('accounts-page')) return;
    window.addEventListener(
      PERIOD_CHANGE_EVENT,
      (event) => {
        const period = (event as CustomEvent<{ period?: string }>).detail?.period;
        if (period && /^\d{4}-\d{2}$/.test(period)) void showMonth(period);
      },
      { signal }
    );
    document.addEventListener('formdata', omitEmptyOwner, { signal });
    document.addEventListener(
      'click',
      (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const button = target?.closest<HTMLButtonElement>('button[data-bond-details]');
        if (button) void editBondDetails(button, signal);
      },
      { signal }
    );
    for (const name of [ACCOUNTS_CHANGED, 'transactions-changed']) {
      document.addEventListener(name, () => void reloadInPlace(), { signal });
    }
    signal.addEventListener('abort', () => islands.abort());
  });
}
