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

  const changes = sheet.querySelector<HTMLElement>('[data-sheet-changes]');
  if (changes) changes.hidden = !data.canChange;
  const editJson = data.editPayload ? JSON.stringify(data.editPayload) : null;
  const canChange = data.canChange && editJson !== null;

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
    setAttribute(history, 'data-toggle-history', data.hasHistory ? data.id : null);
  }

  const convert = sheet.querySelector<HTMLAnchorElement>('[data-sheet-convert]');
  const convertRow = sheet.querySelector<HTMLElement>('[data-sheet-row="convert"]');
  if (convertRow) convertRow.hidden = !(data.canChange && data.convertToRecurringHref);
  if (convert) convert.href = data.convertToRecurringHref || '#';
}

/** Fills the shared sheet from the tapped row and opens it as a modal. */
export function openRowSheet(trigger: HTMLElement): void {
  const sheet = document.getElementById(ROW_SHEET_ID) as HTMLDialogElement | null;
  if (sheet?.tagName !== 'DIALOG' || sheet.hasAttribute('open')) return;
  const data = readRowSheetData(trigger);
  if (!data) return;
  fillRowSheet(sheet, trigger, data);
  // A tap clicks the row without focusing it; the dialog returns focus to whatever had it
  trigger.focus({ preventScroll: true });
  sheet.showModal();
}
