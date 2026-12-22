import { syncRowPanel } from '@/components/molecules/TransactionRowPanel.client';
import { createIslandGroup } from '@/lib/islands/island-group.client';
import { onPageReady } from '@/lib/page-lifecycle.client';
import { DEFAULT_CURRENCY, isValidCurrency } from '@/lib/constants/currency';
import { addToast } from '@/lib/stores/toastStore';
import { initTransactionRowActions } from './TransactionRowActions.client';
import { flushSwipeDeletes, hidePendingDeleteRows } from './TransactionSwipeDelete.client';

const islands = createIslandGroup({
  endpoint: '/api/dashboard',
  regions: { summary: {}, transactions: {}, accounts: {}, bills: {} },
  requireAll: true,
  currency: () => {
    const currency = document.getElementById('dashboard-page')?.dataset.currency ?? '';
    return isValidCurrency(currency) ? currency : DEFAULT_CURRENCY;
  },
});

async function reloadInPlace(): Promise<void> {
  try {
    const result = await islands.refresh(new URLSearchParams());
    if (result.status !== 'rendered') return;
    hidePendingDeleteRows();
    syncRowPanel();
  } catch {
    addToast("Couldn't refresh in place. Loading the page again.", 'error');
    window.location.reload();
  }
}

export function initDashboardPage(): void {
  onPageReady((signal) => {
    if (!document.getElementById('dashboard-page')) return;
    initTransactionRowActions(signal, {
      onDeleted: reloadInPlace,
      onSwipeSettled: (_transactionId, error) => {
        if (!error) void reloadInPlace();
      },
      announce: (message) => {
        const live = document.getElementById('dashboard-live');
        if (live) live.textContent = message;
      },
    });
    document.addEventListener('transactions-changed', () => void reloadInPlace(), { signal });
    signal.addEventListener('abort', () => {
      flushSwipeDeletes();
      islands.abort();
    });
  });
}
