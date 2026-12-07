import { LG_MEDIA_QUERY } from '@/lib/constants/breakpoints';
import type { RowSheetData } from '@/lib/utils/transaction-row';

export const ROW_SHEET_ID = 'transaction-row-sheet';

function isRowSheetData(value: unknown): value is RowSheetData {
  if (!value || typeof value !== 'object') return false;
  const data = value as Partial<RowSheetData>;
  return typeof data.id === 'string' && typeof data.title === 'string';
}

export function readRowSheetData(trigger: HTMLElement): RowSheetData | null {
  try {
    const parsed: unknown = JSON.parse(trigger.dataset.rowSheet ?? '');
    return isRowSheetData(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function setText(sheet: HTMLElement, field: string, value: string): void {
  const valueEl = sheet.querySelector<HTMLElement>(`[data-sheet-field="${field}"]`);
  if (valueEl) valueEl.textContent = value;
  const fieldRow = sheet.querySelector<HTMLElement>(`[data-sheet-row="${field}"]`);
  if (fieldRow) fieldRow.hidden = value === '';
}

function setAttribute(el: Element | null, name: string, value: string | null): void {
  if (!el) return;
  if (value === null) el.removeAttribute(name);
  else el.setAttribute(name, value);
}

/** Copies one row's details and actions into the shared sheet. */
export function fillRowSheet(sheet: HTMLElement, trigger: HTMLElement, data: RowSheetData): void {
  const icon = trigger.querySelector('[data-row-icon]');
  sheet
    .querySelector('[data-sheet-icon]')
    ?.replaceChildren(...(icon ? [icon.cloneNode(true)] : []));

  setText(sheet, 'title', data.title);
  setText(sheet, 'amount', data.signedAmount);
  const amount = sheet.querySelector<HTMLElement>('[data-sheet-field="amount"]');
  if (amount) amount.dataset.income = String(data.isIncome);
  setText(sheet, 'date', data.date);
  setText(sheet, 'category', data.category);
  setText(sheet, 'account', data.account);
  setText(sheet, 'addedBy', data.addedBy);
  setText(sheet, 'recurring', data.isRecurring ? 'Yes' : '');

  const { canChange } = data;
  const changes = sheet.querySelector<HTMLElement>('[data-sheet-changes]');
  if (changes) changes.hidden = !canChange;
  const editJson = canChange ? JSON.stringify(data.editPayload) : null;

  const edit = sheet.querySelector('[data-sheet-edit]');
  setAttribute(edit, 'data-edit-transaction', canChange ? data.id : null);
  setAttribute(edit, 'data-transaction-data', canChange ? editJson : null);
  const duplicate = sheet.querySelector('[data-sheet-duplicate]');
  setAttribute(duplicate, 'data-duplicate-transaction', canChange ? data.id : null);
  setAttribute(duplicate, 'data-transaction-data', canChange ? editJson : null);
  const remove = sheet.querySelector('[data-sheet-delete]');
  setAttribute(remove, 'data-delete-transaction', canChange ? data.id : null);
  setAttribute(
    remove,
    'data-transaction-details',
    canChange ? JSON.stringify(data.deleteDetails) : null
  );
  setAttribute(remove, 'aria-label', `Delete transaction: ${data.title}`);
  setAttribute(edit, 'aria-label', `Edit transaction: ${data.title}`);
  setAttribute(duplicate, 'aria-label', `Duplicate transaction: ${data.title}`);

  const history = sheet.querySelector<HTMLButtonElement>('[data-sheet-history]');
  if (history) {
    history.disabled = !data.hasHistory;
    history.setAttribute('aria-expanded', 'false');
    setAttribute(history, 'data-toggle-history', data.hasHistory ? data.id : null);
  }
  // The previous row's history must not show under this one
  const historyPanel = sheet.querySelector<HTMLElement>('[data-sheet-history-panel]');
  if (historyPanel) {
    historyPanel.dataset.historyContainer = data.id;
    delete historyPanel.dataset.historyLoaded;
    delete historyPanel.dataset.historyAllLoaded;
    historyPanel.replaceChildren();
    historyPanel.classList.add('hidden');
  }

  const convert = sheet.querySelector<HTMLAnchorElement>('[data-sheet-convert]');
  const convertRow = sheet.querySelector<HTMLElement>('[data-sheet-row="convert"]');
  if (convertRow) convertRow.hidden = !(canChange && data.convertToRecurringHref);
  if (convert) convert.href = data.convertToRecurringHref || '#';
}

function clearExpandedRows(): void {
  document
    .querySelectorAll('[data-row-open][aria-expanded]')
    .forEach((row) => row.removeAttribute('aria-expanded'));
}

/** Fills the shared sheet from the tapped row and opens it as a modal. */
export function openRowSheet(trigger: HTMLElement): void {
  const sheet = document.getElementById(ROW_SHEET_ID) as HTMLDialogElement | null;
  if (sheet?.tagName !== 'DIALOG' || sheet.hasAttribute('open')) return;
  const data = readRowSheetData(trigger);
  if (!data) return;
  fillRowSheet(sheet, trigger, data);
  // Marks the row the panel shows, which stays in view beside it from lg
  clearExpandedRows();
  trigger.setAttribute('aria-expanded', 'true');
  // A property, not a listener, so reopening never stacks handlers; a row switch closes and
  // reopens in one task, so the sheet is open again by the time its close event runs
  sheet.onclose = () => {
    if (!sheet.open) clearExpandedRows();
  };
  // A tap clicks the row without focusing it; the dialog returns focus to whatever had it
  trigger.focus({ preventScroll: true });
  sheet.showModal();
}

/**
 * The row button on top at the point, if any. Call it after the sheet closes: while a modal is
 * open the page is inert and hit-testing skips it. A sticky header over a row hides that row.
 */
export function rowAtPoint(sheet: Element, x: number, y: number): HTMLElement | null {
  const topmost = document.elementsFromPoint(x, y).find((el) => !sheet.contains(el));
  return topmost?.closest<HTMLElement>('[data-row-open]') ?? null;
}

let switchInitialized = false;
let pressedOnSheetBackdrop = false;

/**
 * From lg the panel leaves the list in view, so a click on another row through the clear
 * backdrop shows that row instead of only closing the panel.
 */
export function initRowSheetSwitch(): void {
  if (switchInitialized) return;
  switchInitialized = true;
  // A press that starts in the panel and ends over the list is a text selection, not a click
  document.addEventListener(
    'pointerdown',
    (event) => {
      pressedOnSheetBackdrop =
        event.target instanceof HTMLDialogElement && event.target.matches('[data-row-sheet]');
    },
    { capture: true }
  );
  document.addEventListener(
    'click',
    (event) => {
      const sheet = event.target;
      if (
        !(sheet instanceof HTMLDialogElement) ||
        !sheet.open ||
        !sheet.matches('[data-row-sheet]')
      )
        return;
      if (!pressedOnSheetBackdrop || !window.matchMedia(LG_MEDIA_QUERY).matches) return;
      if (event.clientX >= sheet.getBoundingClientRect().left) return;
      // Captured on document, so the backdrop-close listener never sees this click
      event.stopPropagation();
      sheet.close();
      const trigger = rowAtPoint(sheet, event.clientX, event.clientY);
      if (trigger && !trigger.closest('[data-select-mode="true"]')) openRowSheet(trigger);
    },
    { capture: true }
  );
}
