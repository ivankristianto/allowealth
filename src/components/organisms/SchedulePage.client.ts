/**
 * Schedule page: the cell dialog, the holding form and arrow-key movement in the grid.
 * Every write reloads the page from the server, so no figure is computed in the browser.
 */
import { setButtonLoading } from '@/lib/client-utils';
import { isValidCurrency, type Currency } from '@/lib/constants/currency';
import { csrfFetch } from '@/lib/csrf-client';
import { replaceWithSanitizedHtml } from '@/lib/dom/sanitize-fragment';
import { stripAmountFormatting, storedAmountInput } from '@/lib/formatting/amount-input';
import { plainRate, rateError, rateInput, showRateError } from '@/lib/formatting/rate-input';
import { fetchPartial, PartialRequestError } from '@/lib/islands/fetch-partial.client';
import { onPageReady } from '@/lib/page-lifecycle.client';
import { addToast } from '@/lib/stores/toastStore';
import { initMonthSheet } from './ScheduleMonthSheet.client';

const SCROLL_KEY = 'schedule-scroll';
const TERM_FIELDS = [
  'instrument_group',
  'frequency',
  'principal',
  'coupon_rate_pct',
  'purchase_date',
  'maturity_date',
  'first_payment_date',
  'disposed_on',
  'purchase_price',
  'payout_account_id',
] as const;
const AMOUNT_TERMS = ['principal', 'purchase_price'] as const;

interface ApiError {
  error?: { message?: string; details?: Array<{ message?: string }> };
}

async function errorMessage(response: Response, fallback: string): Promise<string> {
  const body = (await response.json().catch(() => null)) as ApiError | null;
  return body?.error?.details?.[0]?.message ?? body?.error?.message ?? fallback;
}

/** Shows a form error and moves focus to the field at fault, or to the message when none is known. */
function showError(target: Element | null, message: string, field?: HTMLElement | null): void {
  if (!(target instanceof HTMLElement)) return;
  target.textContent = message;
  target.classList.remove('hidden');
  if (field) {
    field.setAttribute('aria-invalid', 'true');
    field.focus();
  } else {
    target.tabIndex = -1;
    target.focus();
  }
}

async function reload(): Promise<void> {
  sessionStorage.setItem(
    SCROLL_KEY,
    JSON.stringify({ path: location.pathname + location.search, y: window.scrollY })
  );
  const { navigate } = await import('astro:transitions/client');
  await navigate(location.pathname + location.search, { history: 'replace' });
}

function restoreScroll(): void {
  const saved = sessionStorage.getItem(SCROLL_KEY);
  if (!saved) return;
  sessionStorage.removeItem(SCROLL_KEY);
  const { path, y } = JSON.parse(saved) as { path: string; y: number };
  if (path === location.pathname + location.search) window.scrollTo(0, y);
}

async function send(
  url: string,
  method: 'PUT' | 'POST' | 'DELETE',
  body: unknown,
  failure: string
): Promise<string | null> {
  const response = await csrfFetch(url, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return response.ok ? null : errorMessage(response, failure);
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

/** Runs one save with the form's submit button busy, so a second press cannot send it twice. */
async function whileSaving(form: HTMLFormElement, save: () => Promise<void>): Promise<void> {
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (button?.disabled) return;
  setButtonLoading(button, true);
  try {
    await save();
  } finally {
    setButtonLoading(button, false);
  }
}

async function saveOverride(form: HTMLFormElement): Promise<void> {
  const editor = editorOf(form);
  const input = form.querySelector<HTMLInputElement>('input[name="amount"]');
  if (!editor || !input) return;
  const amount = stripAmountFormatting(input.value, termsCurrency(editor.dataset.currency ?? ''));
  if (amount === '') {
    showError(
      form.querySelector('[data-override-error]'),
      'Type an amount, or reset to computed.',
      input
    );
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

async function resetOverride(button: HTMLElement): Promise<void> {
  const editor = editorOf(button);
  if (!editor) return;
  const failure = await send(
    `/api/accounts/${editor.dataset.accountId}/schedule/overrides/${editor.dataset.month}`,
    'DELETE',
    undefined,
    'The amount could not be reset.'
  );
  if (failure) return void addToast(failure, 'error');
  addToast('Back to the computed amount', 'success');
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
        'The receipt could not be linked.'
      )
    : await send(
        `/api/schedule/receipts/${transactionId}`,
        'DELETE',
        undefined,
        'The receipt could not be unlinked.'
      );
  if (failure) return void addToast(failure, 'error');
  addToast(linking ? 'Receipt linked' : 'Receipt unlinked', 'success');
  await reload();
}

function termsCurrency(code: string): Currency {
  return isValidCurrency(code) ? code : 'IDR';
}

interface TermsNumbers {
  showStoredIn: (currency: Currency) => void;
  retypeIn: (currency: Currency) => void;
}

interface TermNumbers {
  principal: string;
  coupon_rate_pct: string | null;
  purchase_price: string | null;
}

export function termNumbersToSend(
  read: (name: string) => string,
  currency: Currency
): TermNumbers | { rateProblem: string } {
  const rate = plainRate(read('coupon_rate_pct'));
  const rateProblem = rate === '' ? null : rateError(rate, currency);
  if (rateProblem) return { rateProblem };
  return {
    principal: stripAmountFormatting(read('principal'), currency),
    coupon_rate_pct: rate || null,
    purchase_price: stripAmountFormatting(read('purchase_price'), currency) || null,
  };
}

export function attachTermsNumbers(form: HTMLFormElement): TermsNumbers {
  const input = (name: string) => {
    const control = form.elements.namedItem(name);
    return control instanceof HTMLInputElement ? control : null;
  };
  const amounts = AMOUNT_TERMS.map(input)
    .filter((field) => field !== null)
    .map((field) => storedAmountInput(field, 'IDR'));
  const rate = input('coupon_rate_pct');
  return {
    showStoredIn: (currency) => {
      amounts.forEach((amount) => amount.showStored(amount.input.value, currency));
      if (rate) rateInput(rate, currency);
    },
    retypeIn: (currency) => {
      amounts.forEach((amount) => amount.retype(currency));
      if (rate) rateInput(rate, currency);
    },
  };
}

function clearFieldErrors(form: HTMLFormElement): void {
  form
    .querySelectorAll('[aria-invalid="true"]')
    .forEach((field) => field.setAttribute('aria-invalid', 'false'));
  form
    .querySelectorAll<HTMLInputElement>('[data-rate-input]')
    .forEach((field) => showRateError(field, null));
}

function openTerms(
  dialog: HTMLDialogElement,
  trigger: HTMLElement,
  numbers: TermsNumbers | null
): void {
  const form = dialog.querySelector<HTMLFormElement>('[data-terms-form]');
  const title = dialog.querySelector<HTMLElement>('[data-terms-title]');
  const accountField = dialog.querySelector<HTMLElement>('[data-terms-account-field]');
  if (!form || !title || !accountField) return;

  const raw = trigger.dataset.scheduleTerms;
  const terms = raw ? (JSON.parse(raw) as Record<string, string>) : null;
  form.reset();
  form.dataset.accountId = terms?.account_id ?? '';
  form.dataset.currency = terms?.currency ?? '';
  accountField.hidden = terms !== null;
  title.textContent = terms ? `Schedule of ${terms.name}` : 'Add a holding schedule';
  showHoldingPayouts(form, [terms?.payout_account_id ?? '', terms?.payout_suggestion ?? '']);
  if (terms) {
    for (const field of TERM_FIELDS) {
      const control = form.elements.namedItem(field);
      if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) {
        control.value = terms[field] ?? '';
      }
    }
  }
  const accountSelect = form.elements.namedItem('account_id');
  const currencyOf = () =>
    terms?.currency ??
    (accountSelect instanceof HTMLSelectElement
      ? (accountSelect.selectedOptions[0]?.textContent?.match(/\((\w{3})\)\s*$/)?.[1] ?? '')
      : '');
  limitPayoutAccounts(form, currencyOf());
  numbers?.showStoredIn(termsCurrency(currencyOf()));
  if (!terms && accountSelect instanceof HTMLSelectElement) {
    accountSelect.onchange = () => {
      limitPayoutAccounts(form, currencyOf());
      numbers?.retypeIn(termsCurrency(currencyOf()));
    };
  }
  const payout = form.elements.namedItem('payout_account_id');
  const suggested = form.querySelector<HTMLElement>('[data-payout-suggested]');
  const suggestion = terms?.payout_suggestion ?? '';
  const prefill = payout instanceof HTMLSelectElement && payout.value === '' && suggestion !== '';
  if (prefill) payout.value = suggestion;
  const prefilled = prefill && payout.value === suggestion;
  if (suggested) suggested.hidden = !prefilled;
  if (payout instanceof HTMLSelectElement) {
    payout.dataset.suggested = prefilled ? suggestion : '';
    delete payout.dataset.chosen;
  }
  dialog.querySelector('[data-terms-error]')?.classList.add('hidden');
  clearFieldErrors(form);
  trigger.focus();
  dialog.showModal();
}

/** Copies this holding's stored and suggested accounts into the group at the top of the list. */
function showHoldingPayouts(form: HTMLFormElement, ids: string[]): void {
  const payout = form.elements.namedItem('payout_account_id');
  const top = form.querySelector<HTMLOptGroupElement>('[data-payout-top]');
  if (!(payout instanceof HTMLSelectElement) || !top) return;
  top.replaceChildren();
  for (const id of new Set(ids.filter(Boolean))) {
    const source = Array.from(payout.options).find(
      (option) => option.value === id && option.parentElement !== top
    );
    if (source) top.append(source.cloneNode(true));
  }
  top.hidden = top.children.length === 0;
}

/**
 * What the form sends for the payout account. A suggestion the person left untouched stays a
 * suggestion: it is left out, so nothing new is stored. An empty choice clears it.
 */
export function payoutToSend(
  value: string,
  suggested: string,
  chosen: boolean
): string | null | undefined {
  if (!chosen && suggested !== '' && value === suggested) return undefined;
  return value === '' ? null : value;
}

/**
 * Whether a "Pays into" option can be picked: same currency as the holding, and a closed account
 * only as this holding's own stored one, which sits in the group on top. The server refuses any
 * other closed account.
 */
export function payoutOptionShown(
  option: { currency: string; closed: boolean; inTopGroup: boolean },
  holdingCurrency: string
): boolean {
  if (option.currency !== '' && option.currency !== holdingCurrency) return false;
  return !option.closed || option.inTopGroup;
}

/** Hides the accounts that cannot be picked, and any group left with none. */
function limitPayoutAccounts(form: HTMLFormElement, currency: string): void {
  const payout = form.elements.namedItem('payout_account_id');
  const top = form.querySelector<HTMLOptGroupElement>('[data-payout-top]');
  if (!(payout instanceof HTMLSelectElement)) return;
  for (const option of Array.from(payout.options)) {
    const shown = payoutOptionShown(
      {
        currency: option.dataset.currency ?? '',
        closed: 'payoutClosed' in option.dataset,
        inTopGroup: option.parentElement === top,
      },
      currency
    );
    option.disabled = !shown;
    option.hidden = !shown;
  }
  for (const group of Array.from(payout.querySelectorAll<HTMLOptGroupElement>('optgroup'))) {
    if (group !== top) group.hidden = !group.querySelector('option:not([hidden])');
  }
  if (payout.selectedOptions[0]?.disabled) payout.value = '';
}

export async function saveTerms(form: HTMLFormElement): Promise<void> {
  const data = new FormData(form);
  const accountSelect = form.elements.namedItem('account_id');
  const accountId =
    form.dataset.accountId ||
    (accountSelect instanceof HTMLSelectElement ? accountSelect.value : '');
  if (!accountId) {
    showError(
      form.querySelector('[data-terms-error]'),
      'Choose an account.',
      accountSelect instanceof HTMLElement ? accountSelect : null
    );
    return;
  }
  const currency = termsCurrency(
    form.dataset.currency ||
      (accountSelect instanceof HTMLSelectElement
        ? (accountSelect.selectedOptions[0]?.textContent?.match(/\((\w{3})\)\s*$/)?.[1] ?? '')
        : '')
  );
  const text = (name: string) => String(data.get(name) ?? '').trim();
  const payoutField = form.elements.namedItem('payout_account_id');
  const payoutSelect = payoutField instanceof HTMLSelectElement ? payoutField : null;
  const optional = (name: string) => text(name) || null;
  clearFieldErrors(form);
  const numbers = termNumbersToSend(text, currency);
  if ('rateProblem' in numbers) {
    const rateField = form.elements.namedItem('coupon_rate_pct');
    if (rateField instanceof HTMLInputElement) {
      showRateError(rateField, numbers.rateProblem);
      rateField.focus();
    }
    return;
  }

  const failure = await send(
    `/api/accounts/${accountId}/schedule`,
    'PUT',
    {
      instrument_group: text('instrument_group'),
      frequency: text('frequency'),
      principal: numbers.principal,
      coupon_rate_pct: numbers.coupon_rate_pct,
      purchase_date: text('purchase_date'),
      maturity_date: optional('maturity_date'),
      first_payment_date: optional('first_payment_date'),
      disposed_on: optional('disposed_on'),
      purchase_price: numbers.purchase_price,
      payout_account_id: payoutSelect
        ? payoutToSend(
            payoutSelect.value,
            payoutSelect.dataset.suggested ?? '',
            'chosen' in payoutSelect.dataset
          )
        : undefined,
    },
    'The schedule could not be saved.'
  );
  if (failure) {
    showError(form.querySelector('[data-terms-error]'), failure);
    return;
  }
  addToast('Schedule saved', 'success');
  await reload();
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
  const { submitPayment } = await import('./scheduled-payment.client');
  if (!(await submitPayment(form))) return;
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
  restoreScroll();
  scrollToLinkedHolding(page);
  initMonthSheet(signal);

  const cellDialog = document.querySelector<HTMLDialogElement>('#schedule-cell-modal');
  const termsDialog = document.querySelector<HTMLDialogElement>('#schedule-terms-modal');
  const termsForm = termsDialog?.querySelector<HTMLFormElement>('[data-terms-form]');
  const termsNumbers = termsForm ? attachTermsNumbers(termsForm) : null;
  const table = page.querySelector<HTMLTableElement>('[data-schedule-table]');
  if (table) ensureTabStop(table);
  const scroller = page.querySelector<HTMLElement>('[data-schedule-scroll]');
  if (scroller) {
    scrollToCurrentMonth(scroller);
    followGrid(scroller, signal);
  }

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
      const edit = target.closest<HTMLElement>('[data-schedule-edit], [data-schedule-add]');
      if (edit && termsDialog) {
        edit.closest<HTMLElement>('[popover]')?.hidePopover();
        edit.closest<HTMLDialogElement>('#schedule-cell-modal')?.close();
        return openTerms(termsDialog, edit, termsNumbers);
      }
      const reset = target.closest<HTMLElement>('[data-override-reset]');
      if (reset) return void resetOverride(reset);
      const receipt = target.closest<HTMLElement>('[data-receipt-action]');
      if (receipt) return void changeReceipt(receipt);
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
      } else if (form.matches('[data-terms-form]')) {
        event.preventDefault();
        void whileSaving(form, () => saveTerms(form));
      }
    },
    // Capture: the client router's own document listener submits any form not prevented by then
    { signal, capture: true }
  );
  table?.addEventListener('keydown', (event) => moveInGrid(event, table), { signal });
  // Picking the prefilled suggestion again fires no change event, so opening the list counts too
  const markChosen = (event: Event) => {
    const field = event.target;
    if (!(field instanceof HTMLSelectElement) || field.name !== 'payout_account_id') return;
    if (event instanceof KeyboardEvent && ['Tab', 'Shift', 'Escape'].includes(event.key)) return;
    field.dataset.chosen = '';
  };
  for (const type of ['change', 'pointerdown', 'keydown']) {
    document.addEventListener(type, markChosen, { signal });
  }
}

export function initSchedule(): void {
  onPageReady(initSchedulePage);
}
