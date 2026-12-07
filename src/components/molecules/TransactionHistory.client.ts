/**
 * The row details' edit history: `[data-toggle-history]` loads a row's timeline on first open.
 * Delegated on document, since the sheet or panel is filled from whichever row opened it.
 */

import { addToast } from '@/lib/stores/toastStore';
import { fetchPartial } from '@/lib/islands/fetch-partial.client';

let controller: AbortController | null = null;

/** Shows or hides a row's timeline in the details surface (sheet or panel) that holds `trigger`. */
async function toggleHistory(
  trigger: Element,
  transactionId: string,
  showAll = false
): Promise<void> {
  const details = trigger.closest('[data-row-details]');
  const container = details?.querySelector<HTMLElement>(
    `[data-history-container="${CSS.escape(transactionId)}"]`
  );
  if (!details || !container) return;

  const isVisible = !container.classList.contains('hidden');
  const setExpanded = (expanded: boolean) =>
    details
      .querySelectorAll(`[data-toggle-history="${CSS.escape(transactionId)}"]`)
      .forEach((button) => button.setAttribute('aria-expanded', String(expanded)));
  const hasLoaded = container.dataset.historyLoaded === 'true';
  const hasLoadedAll = container.dataset.historyAllLoaded === 'true';

  // If already visible and not requesting "show all", just hide
  if (isVisible && !showAll) {
    container.classList.add('hidden');
    setExpanded(false);
    return;
  }

  // Reuse cached HTML when possible
  if (!showAll && hasLoaded) {
    container.classList.remove('hidden');
    setExpanded(true);
    return;
  }

  if (showAll && hasLoadedAll) {
    container.classList.remove('hidden');
    setExpanded(true);
    return;
  }

  // Fetch history HTML
  try {
    const html = await fetchPartial(
      `/api/transactions/${transactionId}/history`,
      showAll ? { params: { all: 'true' } } : {}
    );
    // The sheet or panel may show another row by now; its container then carries that row's id
    if (container.dataset.historyContainer !== transactionId) return;
    container.innerHTML = html;
    container.classList.remove('hidden');
    setExpanded(true);
    container.dataset.historyLoaded = 'true';
    if (showAll) {
      container.dataset.historyAllLoaded = 'true';
    }
  } catch {
    addToast('Failed to load transaction history', 'error');
  }
}

let initialized = false;

function handleHistoryToggleClick(e: Event): void {
  const target = e.target as HTMLElement;

  const historyBtn = target.closest('[data-toggle-history]');
  if (historyBtn) {
    e.preventDefault();
    const transactionId = historyBtn.getAttribute('data-toggle-history');
    if (transactionId) {
      toggleHistory(historyBtn, transactionId);
    }
    return;
  }

  const showAllBtn = target.closest('[data-show-all-history]');
  if (showAllBtn) {
    e.preventDefault();
    const transactionId = showAllBtn.getAttribute('data-show-all-history');
    if (transactionId) {
      toggleHistory(showAllBtn, transactionId, true);
    }
  }
}

/**
 * Initialize document-level click delegation for history toggle buttons.
 * Safe to call multiple times — only attaches listener once.
 */
export function initTransactionHistory(): void {
  if (initialized) return;
  initialized = true;
  controller = new AbortController();
  const { signal } = controller;
  document.addEventListener('click', handleHistoryToggleClick, { signal });
}

function cleanupTransactionHistory(): void {
  controller?.abort();
  controller = null;
  initialized = false;
}

document.addEventListener('astro:page-load', initTransactionHistory);
document.addEventListener('astro:before-swap', cleanupTransactionHistory);
