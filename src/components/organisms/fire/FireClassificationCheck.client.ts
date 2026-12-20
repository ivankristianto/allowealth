/**
 * Classification check: saves a category intent or an account type through the existing
 * category and account APIs, then soft-reloads the report so every figure comes from the server.
 * After the reload it says which headline figures moved and puts focus back where it was.
 */
import { setButtonLoading } from '@/lib/client-utils';
import {
  describeReclassification,
  parsePending,
  type FireFigures,
  type PendingReclassification,
} from '@/lib/fire/reclassification-note';
import { reloadCurrentPage, sendJson } from '@/lib/fire/settings-request.client';
import { onPageReady } from '@/lib/page-lifecycle.client';

const PENDING_KEY = 'fire-reclassification';
// A live region filled in the same task as the page swap is often not announced
const ANNOUNCE_DELAY_MS = 150;

function readFigures(status: HTMLElement): FireFigures {
  return {
    annualizedBurn: status.dataset.annualizedBurn ?? '',
    investedPlusGold: status.dataset.investedPlusGold ?? '',
    fireNumber: status.dataset.fireNumber ?? '',
  };
}

function currentPath(): string {
  return location.pathname + location.search;
}

function showError(form: HTMLFormElement, select: HTMLSelectElement, message: string): void {
  const error = form.querySelector<HTMLElement>('[data-reclass-error]');
  if (error) error.textContent = message;
  select.setAttribute('aria-invalid', 'true');
  select.focus();
}

function clearError(form: HTMLFormElement, select: HTMLSelectElement): void {
  const error = form.querySelector<HTMLElement>('[data-reclass-error]');
  if (error) error.textContent = '';
  select.removeAttribute('aria-invalid');
}

async function save(form: HTMLFormElement, status: HTMLElement): Promise<void> {
  const select = form.querySelector('select');
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  const { kind, id, name = '', current } = form.dataset;
  if (!select || !id || button?.disabled) return;
  clearError(form, select);
  if (select.value === current) {
    showError(form, select, 'Pick a different choice to save a change.');
    return;
  }

  const choice = select.selectedOptions[0]?.textContent?.trim() ?? select.value;
  const isCategory = kind === 'category';
  setButtonLoading(button, true);
  try {
    await sendJson(
      isCategory ? `/api/categories/${id}` : `/api/accounts/${id}`,
      'PUT',
      isCategory ? { intent: select.value } : { type: select.value }
    );
  } catch (error) {
    setButtonLoading(button, false);
    showError(form, select, error instanceof Error ? error.message : 'The change was not saved.');
    return;
  }

  const pending: PendingReclassification = {
    path: currentPath(),
    scrollY: window.scrollY,
    row: `${kind}:${id}`,
    change: isCategory ? `${name} now counts as ${choice}.` : `${name} is now ${choice}.`,
    before: readFigures(status),
  };
  sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending));
  await reloadCurrentPage();
}

/** Runs once after the reload that a save started: scroll, focus, then the announcement. */
function settlePending(status: HTMLElement): void {
  const pending = parsePending(sessionStorage.getItem(PENDING_KEY));
  sessionStorage.removeItem(PENDING_KEY);
  if (!pending || pending.path !== currentPath()) return;

  window.scrollTo(0, pending.scrollY);
  const panel = document.querySelector<HTMLDetailsElement>('[data-fire-reclass]');
  if (panel) panel.open = true;
  const row = document.querySelector(`[data-reclass-row="${CSS.escape(pending.row)}"] select`);
  const target =
    row instanceof HTMLElement ? row : (panel?.querySelector<HTMLElement>('summary') ?? status);
  target.focus({ preventScroll: target !== status });

  const message = describeReclassification(pending.change, pending.before, readFigures(status));
  window.setTimeout(() => {
    status.textContent = message;
  }, ANNOUNCE_DELAY_MS);
}

function init(signal: AbortSignal): void {
  const status = document.querySelector<HTMLElement>('[data-fire-reclass-status]');
  if (!status) return;
  settlePending(status);

  // Capture phase: ClientRouter turns a bubbling POST submit into a page navigation
  document.addEventListener(
    'submit',
    (event) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement) || !form.matches('[data-reclass-form]')) return;
      event.preventDefault();
      void save(form, status);
    },
    { signal, capture: true }
  );
}

onPageReady(init);
