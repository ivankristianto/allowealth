/**
 * Classification check: saves a category intent or an account type through the existing
 * category and account APIs, then soft-reloads the report so every figure comes from the server.
 * After the reload it says which headline figures moved and puts focus back where it was.
 */
import { setButtonLoading } from '@/lib/client-utils';
import { classificationReviewKey } from '@/lib/fire/classification-review-key';
import {
  describeReclassification,
  parsePending,
  type FireFigures,
  type PendingReclassification,
} from '@/lib/fire/reclassification-note';
import { readJson, reloadCurrentPage, sendJson } from '@/lib/fire/settings-request.client';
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

/** The stored list read just before the write, so a save from another tab or member is kept. */
async function withReview(kind: 'category' | 'account', id: string): Promise<string[]> {
  const settings = await readJson<{ classification_reviewed?: string[] }>('/api/settings/fire');
  const stored = settings.classification_reviewed ?? [];
  return [...new Set([...stored, classificationReviewKey(kind, id)])];
}

/** One save at a time: the page reloads after each, and two saves would race for the note. */
function setSaving(saving: boolean): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    '[data-reclass-form] button[type="submit"]'
  )) {
    button.disabled = saving;
  }
}

async function save(form: HTMLFormElement, status: HTMLElement): Promise<void> {
  const select = form.querySelector('select');
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  const { kind, id, name = '', current } = form.dataset;
  if (!select || !id || button?.disabled) return;
  clearError(form, select);

  const isCategory = kind === 'category';
  const keep = select.value === current;
  const choice = select.selectedOptions[0]?.textContent?.trim() ?? select.value;
  setSaving(true);
  setButtonLoading(button, true);
  try {
    if (keep) {
      await sendJson('/api/settings/fire', 'PUT', {
        classification_reviewed: await withReview(isCategory ? 'category' : 'account', id),
      });
    } else {
      await sendJson(
        isCategory ? `/api/categories/${id}` : `/api/accounts/${id}`,
        'PUT',
        isCategory ? { intent: select.value } : { type: select.value }
      );
    }
  } catch (error) {
    setSaving(false);
    setButtonLoading(button, false);
    showError(form, select, error instanceof Error ? error.message : 'The change was not saved.');
    return;
  }

  const kept = isCategory ? 'everyday spending' : 'Other';
  const pending: PendingReclassification = {
    path: currentPath(),
    scrollY: window.scrollY,
    rows: focusCandidates(`${kind}:${id}`),
    change: keep
      ? `${name} kept as ${kept} and no longer listed.`
      : isCategory
        ? `${name} now counts as ${choice}.`
        : `${name} is now ${choice}.`,
    before: readFigures(status),
  };
  sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending));
  await reloadCurrentPage();
}

/** The saved row, then the rows after it, then those before: a saved row usually leaves the list. */
function focusCandidates(saved: string): string[] {
  const rows = [...document.querySelectorAll<HTMLElement>('[data-reclass-row]')].map(
    (row) => row.dataset.reclassRow ?? ''
  );
  const index = rows.indexOf(saved);
  return index < 0 ? [saved] : [saved, ...rows.slice(index + 1), ...rows.slice(0, index).reverse()];
}

/** Runs once after the reload that a save started: scroll, focus, then the announcement. */
function settlePending(status: HTMLElement): void {
  const pending = parsePending(sessionStorage.getItem(PENDING_KEY));
  sessionStorage.removeItem(PENDING_KEY);
  if (!pending || pending.path !== currentPath()) return;

  // Open first, so the restored position is measured against the open check
  const panel = document.querySelector<HTMLDetailsElement>('[data-fire-reclass]');
  if (panel) panel.open = true;
  window.scrollTo(0, pending.scrollY);
  const control = pending.rows
    .map((row) =>
      document.querySelector<HTMLElement>(`[data-reclass-row="${CSS.escape(row)}"] select`)
    )
    .find((element) => element !== null);
  // focus() scrolls only when the target is out of view
  (control ?? panel?.querySelector<HTMLElement>('summary') ?? status).focus();

  const message = describeReclassification(pending.change, pending.before, readFigures(status));
  window.setTimeout(() => {
    status.textContent = message;
  }, ANNOUNCE_DELAY_MS);
}

function init(signal: AbortSignal): void {
  const status = document.querySelector<HTMLElement>('[data-fire-reclass-status]');
  if (!status) {
    // The reload after a save failed to load the report; the note must not surface later
    sessionStorage.removeItem(PENDING_KEY);
    return;
  }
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
