/**
 * Schedule page: the cell dialog, the holding form and arrow-key movement in the grid.
 * Every write reloads the page from the server, so no figure is computed in the browser.
 */
import { replaceWithSanitizedHtml } from '@/lib/dom/sanitize-fragment';
import { stripAmountFormatting, storedAmountInput } from '@/lib/formatting/amount-input';
import { fetchPartial, PartialRequestError } from '@/lib/islands/fetch-partial.client';
import { onPageReady } from '@/lib/page-lifecycle.client';
import { addToast } from '@/lib/stores/toastStore';
import { initMonthSheet } from './ScheduleMonthSheet.client';
import {
  clearError,
  send,
  showError,
  termsCurrency,
  whileSaving,
  whileWorking,
} from './ScheduleForm.client';
import type { TermsForm } from './ScheduleTerms.client';

const PLACE_KEY = 'schedule-place';

interface Place {
  path: string;
  tops: number[];
  left: number;
  collapsed: string[];
  accountId?: string;
  month?: string;
}

const currentPath = () => location.pathname + location.search;
const pageScrollers = () => [
  document.documentElement,
  ...document.querySelectorAll<HTMLElement>('[data-scroll-container]'),
];
const gridScroller = () => document.querySelector<HTMLElement>('[data-schedule-scroll]');

async function reload(): Promise<void> {
  const dialog = document.querySelector<HTMLElement>('#schedule-cell-modal[open]');
  const editor = dialog?.querySelector<HTMLElement>('[data-schedule-editor]');
  const collapsed = document.querySelectorAll<HTMLElement>(
    '[data-schedule-group-toggle][aria-expanded="false"]'
  );
  const place: Place = {
    path: currentPath(),
    tops: pageScrollers().map(({ scrollTop }) => scrollTop),
    left: gridScroller()?.scrollLeft ?? 0,
    collapsed: Array.from(collapsed, (toggle) => toggle.dataset.scheduleGroupToggle ?? ''),
    accountId: editor?.dataset.accountId,
    month: dialog?.dataset.openedFrom,
  };
  sessionStorage.setItem(PLACE_KEY, JSON.stringify(place));
  const { navigate } = await import('astro:transitions/client');
  await navigate(place.path, { history: 'replace' });
}

function focusHolding(page: HTMLElement, accountId: string, month = ''): void {
  const cell = `[data-schedule-cell][data-account-id="${accountId}"]`;
  const targets = [
    `${cell}[data-month="${month}"]`,
    `[data-schedule-row="${accountId}"] [data-holding-facts-open]`,
    cell,
  ].flatMap((selector) => Array.from(page.querySelectorAll<HTMLElement>(selector)));
  targets.find((target) => target.checkVisibility())?.focus({ preventScroll: true });
}

function restorePlace(page: HTMLElement, table: HTMLTableElement | null): void {
  const saved = sessionStorage.getItem(PLACE_KEY);
  if (!saved) return;
  sessionStorage.removeItem(PLACE_KEY);
  const place = JSON.parse(saved) as Place;
  if (place.path !== currentPath()) return;
  for (const group of place.collapsed) {
    const toggle = page.querySelector<HTMLElement>(`[data-schedule-group-toggle="${group}"]`);
    if (toggle && table) toggleGroup(toggle, table);
  }
  const grid = gridScroller();
  if (grid) grid.scrollLeft = place.left;
  pageScrollers().forEach((scroller, index) =>
    scroller.scrollTo({ top: place.tops[index] ?? 0, behavior: 'instant' })
  );
  if (place.accountId) focusHolding(page, place.accountId, place.month);
}

async function termsSaved(): Promise<void> {
  addToast('Schedule saved', 'success');
  await reload();
}

type EntryControl = HTMLInputElement | HTMLSelectElement;

const entriesOf = (body: HTMLElement) =>
  Array.from(
    body.querySelectorAll<EntryControl>(
      ':is([data-override-form], [data-payment-form]) :is(input, select)'
    )
  );

export function unsavedEntry(body: HTMLElement): EntryControl | undefined {
  return entriesOf(body).find((control) => control.value !== control.dataset.loadedValue);
}

let latestCellRequest = 0;

async function loadCell(body: HTMLElement, accountId: string, month: string): Promise<boolean> {
  const request = ++latestCellRequest;
  try {
    const html = await fetchPartial('/api/schedule/cell', {
      params: { account_id: accountId, month },
    });
    if (request !== latestCellRequest) return false;
    replaceWithSanitizedHtml(body, html);
    wireCellAmounts(body);
    return true;
  } catch (error) {
    if (request !== latestCellRequest) return false;
    throw error;
  }
}

const cellFailure = (error: unknown) =>
  error instanceof PartialRequestError ? error.message : 'This month could not be loaded.';

async function openCell(
  dialog: HTMLDialogElement,
  cell: HTMLElement,
  returnFocusTo: HTMLElement
): Promise<void> {
  const body = dialog.querySelector<HTMLElement>('[data-cell-body]');
  const loading = dialog.querySelector<HTMLElement>('[data-cell-loading]');
  if (!body || !loading) return;
  body.replaceChildren();
  body.inert = false;
  loading.hidden = false;
  dialog.dataset.openedFrom = returnFocusTo.dataset.month ?? '';
  returnFocusTo.focus();
  dialog.showModal();
  try {
    if (!(await loadCell(body, cell.dataset.accountId ?? '', cell.dataset.month ?? ''))) return;
  } catch (error) {
    dialog.close();
    addToast(cellFailure(error), 'error');
  }
  loading.hidden = true;
}

const monthBar = (body: HTMLElement, month: string) =>
  body.querySelector<HTMLElement>(`[data-holding-month][data-month="${month}"]`);

export async function switchMonth(
  body: HTMLElement,
  month: string,
  { discard = false } = {}
): Promise<void> {
  const editor = body.querySelector<HTMLElement>('[data-schedule-editor]');
  const unsaved = body.querySelector<HTMLElement>('[data-unsaved]');
  const failed = body.querySelector<HTMLElement>('[data-switch-error]');
  if (!editor || !unsaved || !failed || editor.dataset.month === month) return;
  failed.hidden = true;
  if (!discard && unsavedEntry(body)) {
    unsaved.dataset.month = month;
    unsaved.hidden = false;
    unsaved.querySelector<HTMLElement>('[data-unsaved-keep]')?.focus();
    return;
  }
  const top = monthBar(body, month)?.getBoundingClientRect().top ?? 0;
  body.inert = true;
  try {
    if (!(await loadCell(body, editor.dataset.accountId ?? '', month))) return;
  } catch (error) {
    failed.textContent = cellFailure(error);
    failed.hidden = false;
  }
  body.inert = false;
  const bar = monthBar(body, month);
  const scroller = body.querySelector<HTMLElement>('[data-cell-scroll]');
  if (!bar || !scroller) return;
  bar.focus({ preventScroll: true });
  scroller.scrollTop += bar.getBoundingClientRect().top - top;
}

function keepEditing(body: HTMLElement): void {
  const unsaved = body.querySelector<HTMLElement>('[data-unsaved]');
  if (unsaved) unsaved.hidden = true;
  const entry = unsavedEntry(body);
  const fold = entry?.closest('details');
  if (fold) fold.open = true;
  entry?.focus();
}

export function wireCellAmounts(body: HTMLElement): void {
  const currency = termsCurrency(
    body.querySelector<HTMLElement>('[data-schedule-editor]')?.dataset.currency ?? ''
  );
  body
    .querySelectorAll<HTMLInputElement>('form input[name="amount"]')
    .forEach((input) => storedAmountInput(input, currency));
  entriesOf(body).forEach((control) => (control.dataset.loadedValue = control.value));
}

function editorOf(element: Element): HTMLElement | null {
  return element.closest<HTMLElement>('[data-schedule-editor]');
}

async function saveOverride(form: HTMLFormElement): Promise<void> {
  const editor = editorOf(form);
  const input = form.querySelector<HTMLInputElement>('input[name="amount"]');
  if (!editor || !input) return;
  clearError(form.querySelector('[data-override-error]'), input);
  const amount = stripAmountFormatting(input.value, termsCurrency(editor.dataset.currency ?? ''));
  if (amount === '') {
    showError(form.querySelector('[data-override-error]'), 'Type an amount.', input);
    return;
  }
  const failure = await send(
    `/api/accounts/${editor.dataset.accountId}/schedule/overrides/${editor.dataset.month}`,
    'PUT',
    { amount },
    'The amount could not be saved.'
  );
  if (failure) {
    showError(form.querySelector('[data-override-error]'), failure, input);
    return;
  }
  addToast('Amount saved', 'success');
  await reload();
}

function reportProblem(button: HTMLElement, message: string): void {
  const inDialog = editorOf(button)?.querySelector<HTMLElement>('[data-switch-error]');
  if (!inDialog) return void addToast(message, 'error');
  inDialog.textContent = message;
  inDialog.hidden = false;
}

function clearProblem(button: HTMLElement): void {
  const inDialog = editorOf(button)?.querySelector<HTMLElement>('[data-switch-error]');
  if (inDialog) inDialog.hidden = true;
}

async function resetOverride(button: HTMLElement): Promise<void> {
  const editor = editorOf(button);
  if (!editor) return;
  const failure = await send(
    `/api/accounts/${editor.dataset.accountId}/schedule/overrides/${editor.dataset.month}`,
    'DELETE',
    undefined,
    'The amount could not be removed.'
  );
  if (failure) return reportProblem(button, failure);
  addToast('Your amount was removed', 'success');
  await reload();
}

async function changeReceipt(button: HTMLElement): Promise<void> {
  const editor = editorOf(button);
  const transactionId = button.dataset.transactionId;
  if (!editor || !transactionId) return;
  const linking = button.dataset.receiptAction === 'link';
  const failure = linking
    ? await send(
        '/api/schedule/receipts',
        'POST',
        {
          transaction_id: transactionId,
          account_id: editor.dataset.accountId,
          month: editor.dataset.month,
        },
        'The payment could not be linked.'
      )
    : await send(
        `/api/schedule/receipts/${transactionId}`,
        'DELETE',
        undefined,
        'The payment could not be unlinked.'
      );
  if (failure) return reportProblem(button, failure);
  addToast(linking ? 'Payment linked' : 'Payment unlinked', 'success');
  await reload();
}

function press(
  button: HTMLButtonElement,
  work: (button: HTMLButtonElement) => Promise<void>
): Promise<void> {
  clearProblem(button);
  return whileWorking(button, () => work(button));
}

/** One tab stop for the grid; arrows, Home and End move between cells. */
function moveInGrid(event: KeyboardEvent, table: HTMLTableElement): void {
  const current = (event.target as HTMLElement).closest<HTMLElement>('[data-schedule-cell]');
  const row = current?.closest('tr');
  if (!current || !row) return;
  const rows = Array.from(
    table.querySelectorAll<HTMLTableRowElement>('tr[data-schedule-row]:not([hidden])')
  );
  const cellsOf = (target: HTMLTableRowElement) =>
    Array.from(target.querySelectorAll<HTMLElement>('[data-schedule-cell]'));
  const cells = cellsOf(row);
  const column = cells.indexOf(current);
  const rowIndex = rows.indexOf(row);

  let next: HTMLElement | undefined;
  if (event.key === 'ArrowRight') next = cells[column + 1];
  else if (event.key === 'ArrowLeft') next = cells[column - 1];
  else if (event.key === 'Home') next = cells[0];
  else if (event.key === 'End') next = cells[cells.length - 1];
  else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    const step = event.key === 'ArrowDown' ? 1 : -1;
    const month = current.dataset.month;
    for (let index = rowIndex + step; index >= 0 && index < rows.length && !next; index += step) {
      next = cellsOf(rows[index]!).find((cell) => cell.dataset.month === month);
    }
  }
  if (!next) return;
  event.preventDefault();
  current.tabIndex = -1;
  next.tabIndex = 0;
  next.focus();
}

/** The grid keeps exactly one tab stop, and it must sit on a cell of a row that is showing. */
function ensureTabStop(table: HTMLTableElement): void {
  const cells = Array.from(table.querySelectorAll<HTMLElement>('[data-schedule-cell]'));
  const showing = (cell: HTMLElement) => !cell.closest('tr')?.hidden;
  const stop = cells.find((cell) => cell.tabIndex === 0 && showing(cell)) ?? cells.find(showing);
  for (const cell of cells) cell.tabIndex = cell === stop ? 0 : -1;
}

/** Show or hide the holdings of one group; its subtotal row stays. */
function toggleGroup(button: HTMLElement, table: HTMLTableElement): void {
  const expanded = button.getAttribute('aria-expanded') !== 'true';
  button.setAttribute('aria-expanded', String(expanded));
  button.querySelector('[data-chevron]')?.classList.toggle('-rotate-90', !expanded);
  table
    .querySelectorAll<HTMLTableRowElement>(`tr[data-group="${button.dataset.scheduleGroupToggle}"]`)
    .forEach((row) => (row.hidden = !expanded));
  ensureTabStop(table);
}

/** Twelve exact months can be wider than the card, so start with the current month in view. */
function scrollToCurrentMonth(scroller: HTMLElement): void {
  const month = scroller.dataset.scrollTo;
  const column = month ? scroller.querySelector<HTMLElement>(`[data-month-col="${month}"]`) : null;
  const total = scroller.querySelector<HTMLElement>('thead tr:last-child th:last-child');
  if (!column) return;
  const visibleEnd = scroller.clientWidth - (total?.offsetWidth ?? 0);
  scroller.scrollLeft = Math.max(column.offsetLeft + column.offsetWidth - visibleEnd, 0);
}

/**
 * The pinned header copy and the rail at the foot of the window follow the grid sideways. The
 * rail shows only while the months overflow, and moving it moves the grid.
 */
function followGrid(scroller: HTMLElement, signal: AbortSignal): void {
  const scope = scroller.parentElement;
  const head = scope?.querySelector<HTMLElement>('[data-schedule-head]');
  const rail = scope?.querySelector<HTMLElement>('[data-schedule-rail]');
  const follow = () => {
    if (head) head.scrollLeft = scroller.scrollLeft;
    if (rail) rail.scrollLeft = scroller.scrollLeft;
  };
  scroller.addEventListener('scroll', follow, { signal, passive: true });
  rail?.addEventListener('scroll', () => (scroller.scrollLeft = rail.scrollLeft), {
    signal,
    passive: true,
  });
  head?.addEventListener(
    'wheel',
    (event) => {
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
      scroller.scrollLeft += event.deltaX;
      event.preventDefault();
    },
    { signal }
  );
  if (rail) {
    const fit = () => {
      const overflows = scroller.scrollWidth > scroller.clientWidth + 1;
      rail.hidden = !overflows;
      scroller.toggleAttribute('data-rail', overflows);
      follow();
    };
    const observer = new ResizeObserver(fit);
    observer.observe(scroller);
    signal.addEventListener('abort', () => observer.disconnect());
    fit();
  }
  follow();
}

async function recordFromCell(form: HTMLFormElement): Promise<void> {
  const loading = import('./scheduled-payment.client').catch(() => null);
  await whileSaving(form, async () => void (await loading));
  const payments = await loading;
  if (!payments) {
    showError(
      form.querySelector('[data-payment-error]'),
      'The payment could not be recorded. Check the connection and try again.'
    );
    return;
  }
  if (!(await payments.submitPayment(form))) return;
  addToast('Payment recorded', 'success');
  await reload();
}

/**
 * Bring the holding a link names (`#schedule-row-<id>`) into view. Below lg the grid is hidden,
 * so its row cannot be the target; the month view lists the same holding.
 */
function scrollToLinkedHolding(page: HTMLElement): void {
  const id = /^#schedule-row-([\w-]+)$/.exec(location.hash)?.[1];
  if (!id) return;
  const row = document.getElementById(`schedule-row-${id}`);
  const target =
    row && row.getClientRects().length > 0
      ? row
      : page.querySelector<HTMLElement>(`[data-schedule-month-holding="${id}"]`);
  target?.scrollIntoView({ block: 'start' });
  // Coming Back to this entry should keep the reader's place, not jump to the holding again
  history.replaceState(history.state, '', location.pathname + location.search);
}

function initSchedulePage(signal: AbortSignal): void {
  const page = document.querySelector<HTMLElement>('[data-schedule-page]');
  if (!page) return;
  scrollToLinkedHolding(page);
  initMonthSheet(signal);

  const cellDialog = document.querySelector<HTMLDialogElement>('#schedule-cell-modal');
  const termsDialog = document.querySelector<HTMLDialogElement>('#schedule-terms-modal');
  let termsForm: TermsForm | null = null;
  const openTerms = async (button: HTMLButtonElement) => {
    if (!termsDialog) return;
    try {
      const { attachTermsForm } = await import('./ScheduleTerms.client');
      termsForm ??= attachTermsForm(termsDialog, termsSaved, signal);
    } catch {
      return reportProblem(
        button,
        'The form could not be loaded. Check your connection and try again.'
      );
    }
    if (signal.aborted || !button.checkVisibility()) return;
    button.closest<HTMLElement>('[popover]')?.hidePopover();
    button.closest<HTMLDialogElement>('#schedule-cell-modal')?.close();
    termsForm?.open(button, button.dataset.scheduleTerms);
  };
  const table = page.querySelector<HTMLTableElement>('[data-schedule-table]');
  if (table) ensureTabStop(table);
  const scroller = page.querySelector<HTMLElement>('[data-schedule-scroll]');
  if (scroller) {
    scrollToCurrentMonth(scroller);
    followGrid(scroller, signal);
  }
  restorePlace(page, table);

  document.addEventListener(
    'click',
    (event) => {
      const target = event.target as HTMLElement;
      const cell = target.closest<HTMLElement>('[data-schedule-cell]');
      if (cell && cellDialog) return void openCell(cellDialog, cell, cell);
      const cellBody = target.closest<HTMLElement>('[data-cell-body]');
      const bar = target.closest<HTMLElement>('[data-holding-month]');
      if (bar && cellBody) return void switchMonth(cellBody, bar.dataset.month ?? '');
      if (bar && cellDialog) {
        const panel = bar.closest<HTMLElement>('[popover]');
        const opener = page.querySelector<HTMLElement>(`[popovertarget="${panel?.id}"]`);
        panel?.hidePopover();
        return void openCell(cellDialog, bar, opener ?? bar);
      }
      if (cellBody && target.closest('[data-unsaved-keep]')) return keepEditing(cellBody);
      const discard = target.closest('[data-unsaved-discard]');
      if (cellBody && discard) {
        const month = discard.closest<HTMLElement>('[data-unsaved]')?.dataset.month ?? '';
        return void switchMonth(cellBody, month, { discard: true });
      }
      const toggle = target.closest<HTMLElement>('[data-schedule-group-toggle]');
      if (toggle && table) return toggleGroup(toggle, table);
      const edit = target.closest<HTMLButtonElement>('[data-schedule-edit], [data-schedule-add]');
      if (edit) return void press(edit, openTerms);
      const reset = target.closest<HTMLButtonElement>('[data-override-reset]');
      if (reset) return void press(reset, resetOverride);
      const receipt = target.closest<HTMLButtonElement>('[data-receipt-action]');
      if (receipt) return void press(receipt, changeReceipt);
    },
    { signal }
  );
  document.addEventListener(
    'submit',
    (event) => {
      const form = event.target as HTMLFormElement;
      if (form.matches('[data-override-form]')) {
        event.preventDefault();
        void whileSaving(form, () => saveOverride(form));
      } else if (form.matches('[data-payment-form]')) {
        event.preventDefault();
        void recordFromCell(form);
      }
    },
    // Capture: the client router's own document listener submits any form not prevented by then
    { signal, capture: true }
  );
  table?.addEventListener('keydown', (event) => moveInGrid(event, table), { signal });
}

export function initSchedule(): void {
  onPageReady(initSchedulePage);
}
