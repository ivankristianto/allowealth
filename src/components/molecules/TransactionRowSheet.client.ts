import type { RowSheetData } from '@/lib/utils/transaction-row';
import { rowActionAttributes, type RowAction } from '@/lib/utils/transaction-row-actions';
import { claimOverlayEntry } from '@/lib/ui/overlay-history.client';

export const ROW_SHEET_ID = 'transaction-row-sheet';

function isRowSheetData(value: unknown): value is RowSheetData {
  if (!value || typeof value !== 'object') return false;
  const data = value as Partial<RowSheetData>;
  return typeof data.id === 'string' && typeof data.title === 'string';
}

function parseRowSheetData(json: string | undefined): RowSheetData | null {
  try {
    const parsed: unknown = JSON.parse(json ?? '');
    return isRowSheetData(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function readRowSheetData(trigger: HTMLElement): RowSheetData | null {
  return parseRowSheetData(trigger.dataset.rowSheet);
}

/**
 * The row an Edit, Duplicate or Delete button acts on: the row the sheet or panel holding it
 * shows, or the row it sits in. Each row serializes its data once, in `data-row-sheet`.
 */
export function rowDataForAction(action: Element): RowSheetData | null {
  const host = action.closest<HTMLElement>('[data-row-details]');
  if (host) return parseRowSheetData(host.dataset.rowData);
  const row = action
    .closest('[data-transaction-card]')
    ?.querySelector<HTMLElement>('[data-row-open][data-row-sheet]');
  return row ? readRowSheetData(row) : null;
}

function setText(sheet: HTMLElement, field: string, value: string): void {
  const valueEl = sheet.querySelector<HTMLElement>(`[data-sheet-field="${field}"]`);
  if (valueEl) valueEl.textContent = value;
  const fieldRow = sheet.querySelector<HTMLElement>(`[data-sheet-row="${field}"]`);
  if (fieldRow) fieldRow.hidden = value === '';
}

function setAction(el: Element | null, action: RowAction, data: RowSheetData): void {
  if (!el) return;
  for (const [name, value] of Object.entries(rowActionAttributes(action, data.id, data.title))) {
    // A read-only row keeps the label but loses the id the click handler acts on
    if (name.startsWith('data-') && !data.canChange) el.removeAttribute(name);
    else el.setAttribute(name, value);
  }
}

/** Copies one row's details and actions into the shared sheet or the docked panel. */
export function fillRowSheet(sheet: HTMLElement, trigger: HTMLElement, data: RowSheetData): void {
  sheet.dataset.rowData = trigger.dataset.rowSheet ?? '';
  const icon = trigger.querySelector('[data-row-icon]');
  sheet
    .querySelector('[data-sheet-icon]')
    ?.replaceChildren(...(icon ? [icon.cloneNode(true)] : []));

  setText(sheet, 'title', data.title);
  setText(sheet, 'amount', data.signedAmount);
  const amount = sheet.querySelector<HTMLElement>('[data-sheet-field="amount"]');
  if (amount) amount.dataset.income = String(data.isIncome);
  setText(sheet, 'date', data.date);
  setText(sheet, 'transferFrom', data.transferFrom ?? '');
  setText(sheet, 'transferTo', data.transferTo ?? '');
  setText(sheet, 'amountSent', data.amountSent ?? '');
  setText(sheet, 'amountReceived', data.amountReceived ?? '');
  setText(sheet, 'rate', data.exchangeRate ?? '');
  setText(sheet, 'category', data.category);
  setText(sheet, 'account', data.account);
  setText(sheet, 'addedBy', data.addedBy);
  setText(sheet, 'recurring', data.isRecurring ? 'Yes' : '');

  const { canChange } = data;
  const changes = sheet.querySelector<HTMLElement>('[data-sheet-changes]');
  if (changes) changes.hidden = !canChange;
  setAction(sheet.querySelector('[data-sheet-edit]'), 'edit', data);
  const duplicate = sheet.querySelector<HTMLElement>('[data-sheet-duplicate]');
  setAction(duplicate, 'duplicate', data);
  if (duplicate) duplicate.hidden = data.editPayload?.type === 'transfer';
  setAction(sheet.querySelector('[data-sheet-delete]'), 'delete', data);

  const history = sheet.querySelector<HTMLButtonElement>('[data-sheet-history]');
  if (history) {
    history.disabled = !data.hasHistory;
    history.setAttribute('aria-expanded', 'false');
    if (data.hasHistory) history.setAttribute('data-toggle-history', data.id);
    else history.removeAttribute('data-toggle-history');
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

export function clearExpandedRows(): void {
  document.querySelectorAll('[data-row-open][aria-expanded]').forEach((row) => {
    // A row that controls the docked panel is a disclosure, so it stays explicitly collapsed
    if (row.hasAttribute('aria-controls')) row.setAttribute('aria-expanded', 'false');
    else row.removeAttribute('aria-expanded');
  });
}

export function markExpanded(trigger: HTMLElement): void {
  clearExpandedRows();
  trigger.setAttribute('aria-expanded', 'true');
}

export function openRowSheet(trigger: HTMLElement): void {
  const sheet = document.getElementById(ROW_SHEET_ID) as HTMLDialogElement | null;
  if (sheet?.tagName !== 'DIALOG' || sheet.hasAttribute('open')) return;
  const data = readRowSheetData(trigger);
  if (!data) return;
  fillRowSheet(sheet, trigger, data);
  markExpanded(trigger);
  // Back closes the sheet; Escape, the close button and the backdrop release the entry
  const releaseHistoryEntry = claimOverlayEntry(() => sheet.close());
  // A property, not a listener, so reopening never stacks handlers
  sheet.onclose = () => {
    releaseHistoryEntry();
    clearExpandedRows();
  };
  // A tap clicks the row without focusing it; the dialog returns focus to whatever had it
  trigger.focus({ preventScroll: true });
  sheet.showModal();
}
