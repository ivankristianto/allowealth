/**
 * Classification check: saves a category intent or an account type through the existing
 * category and account APIs, then soft-reloads the report so every figure comes from the server.
 * After the reload it says which headline figures moved and puts focus back where it was.
 */
import { setButtonLoading } from '@/lib/client-utils';
import { classificationReviewKey } from '@/lib/fire/classification-review-key';
import {
  describeReclassification,
  focusOrder,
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

/** One save at a time: the page reloads after each, and two saves would race for the note. */
function setSaving(saving: boolean): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-reclass-save]')) {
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
        keep_classification: classificationReviewKey(isCategory ? 'category' : 'account', id),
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
    expanded: [...document.querySelectorAll<HTMLButtonElement>('[data-reclass-more]')]
      .filter((button) => button.getAttribute('aria-expanded') === 'true')
      .map((button) => button.getAttribute('aria-controls') ?? ''),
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

function focusCandidates(saved: string): string[] {
  return focusOrder(
    [...document.querySelectorAll<HTMLElement>('[data-reclass-row]')].map(
      (row) => row.dataset.reclassRow ?? ''
    ),
    saved
  );
}

/** Shows or folds the rows past the first few; the button names what it will do next. */
function setExpanded(button: HTMLButtonElement, expanded: boolean): void {
  const list = document.getElementById(button.getAttribute('aria-controls') ?? '');
  if (!list) return;
  list.hidden = !expanded;
  button.setAttribute('aria-expanded', String(expanded));
  const text = expanded ? button.dataset.hideLabel : button.dataset.showLabel;
  if (text) button.textContent = text;
}

/** Unfolds the list holding `element`, so it can take focus. */
function reveal(element: HTMLElement): void {
  const list = element.closest<HTMLElement>('ul[hidden]');
  if (!list?.id) return;
  const button = document.querySelector<HTMLButtonElement>(
    `[data-reclass-more][aria-controls="${CSS.escape(list.id)}"]`
  );
  if (button) setExpanded(button, true);
}

/** Runs once after the reload that a save started: scroll, focus, then the announcement. */
function settlePending(status: HTMLElement): void {
  const pending = parsePending(sessionStorage.getItem(PENDING_KEY));
  sessionStorage.removeItem(PENDING_KEY);
  if (!pending || pending.path !== currentPath()) return;

  // Open first, so the restored position is measured against the open check
  const panel = document.querySelector<HTMLDetailsElement>('[data-fire-reclass]');
  if (panel) panel.open = true;
  for (const id of pending.expanded) {
    const button = document.querySelector<HTMLButtonElement>(
      `[data-reclass-more][aria-controls="${CSS.escape(id)}"]`
    );
    if (button) setExpanded(button, true);
  }
  window.scrollTo(0, pending.scrollY);
  const control = pending.rows
    .map((row) =>
      document.querySelector<HTMLElement>(`[data-reclass-row="${CSS.escape(row)}"] select`)
    )
    .find((element) => element !== null);
  if (control) reveal(control);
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
  // Rendered disabled, so a submit before this script binds cannot post the page to itself
  setSaving(false);

  document.addEventListener(
    'click',
    (event) => {
      const button = (event.target as Element | null)?.closest<HTMLButtonElement>(
        '[data-reclass-more]'
      );
      if (button) setExpanded(button, button.getAttribute('aria-expanded') !== 'true');
    },
    { signal }
  );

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
