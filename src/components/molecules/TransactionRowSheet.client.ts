import { LG_MEDIA_QUERY } from '@/lib/constants/breakpoints';
import type { RowSheetData } from '@/lib/utils/transaction-row';

export const ROW_SHEET_ID = 'transaction-row-sheet';
export const ROW_PANEL_ID = 'transaction-row-panel';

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
  document.querySelectorAll('[data-row-open][aria-expanded]').forEach((row) => {
    // A row that controls the docked panel is a disclosure, so it stays explicitly collapsed
    if (row.hasAttribute('aria-controls')) row.setAttribute('aria-expanded', 'false');
    else row.removeAttribute('aria-expanded');
  });
}

/**
 * Gives rows beside a docked panel the semantics of what they open: from lg a disclosure of the
 * aside (`aria-controls`, `aria-expanded`), below lg a button that opens the modal sheet.
 */
export function syncRowDisclosure(): void {
  const docked = window.matchMedia(LG_MEDIA_QUERY).matches;
  const sheetOpen = document.getElementById(ROW_SHEET_ID)?.hasAttribute('open') ?? false;
  document.querySelectorAll('[data-row-panel-host]').forEach((host) => {
    const panel = host.querySelector('[data-row-panel]');
    if (!panel) return;
    host.querySelectorAll('[data-row-open]').forEach((row) => {
      // Its modal sheet is still open; the sheet's close event syncs it
      if (sheetOpen && row.getAttribute('aria-expanded') === 'true') return;
      if (row.closest('[data-select-mode="true"]')) {
        // In select mode the row toggles its checkbox (aria-pressed) and opens nothing
        row.removeAttribute('aria-haspopup');
        row.removeAttribute('aria-controls');
        row.removeAttribute('aria-expanded');
      } else if (docked) {
        row.removeAttribute('aria-haspopup');
        row.setAttribute('aria-controls', panel.id);
        if (!row.hasAttribute('aria-expanded')) row.setAttribute('aria-expanded', 'false');
      } else {
        row.setAttribute('aria-haspopup', 'dialog');
        row.removeAttribute('aria-controls');
        if (row.getAttribute('aria-expanded') === 'false') row.removeAttribute('aria-expanded');
      }
    });
  });
}

function markExpanded(trigger: HTMLElement): void {
  clearExpandedRows();
  trigger.setAttribute('aria-expanded', 'true');
}

/** Fills the details from the tapped row: the docked panel when the page has one, else the sheet. */
export function openRowSheet(trigger: HTMLElement): void {
  const panel = dockedPanelFor(trigger);
  if (panel) {
    // The row is a disclosure from lg: activating the expanded one collapses it
    if (!panel.hidden && shownRow(panel) === trigger) closeRowPanel(panel);
    else showInPanel(panel, trigger);
    return;
  }
  const sheet = document.getElementById(ROW_SHEET_ID) as HTMLDialogElement | null;
  if (sheet?.tagName !== 'DIALOG' || sheet.hasAttribute('open')) return;
  const data = readRowSheetData(trigger);
  if (!data) return;
  fillRowSheet(sheet, trigger, data);
  markExpanded(trigger);
  // A property, not a listener, so reopening never stacks handlers
  sheet.onclose = () => {
    clearExpandedRows();
    syncRowDisclosure();
  };
  // A tap clicks the row without focusing it; the dialog returns focus to whatever had it
  trigger.focus({ preventScroll: true });
  sheet.showModal();
}

function dockedPanelFor(trigger: HTMLElement): HTMLElement | null {
  if (!window.matchMedia(LG_MEDIA_QUERY).matches) return null;
  return (
    trigger.closest('[data-row-panel-host]')?.querySelector<HTMLElement>('[data-row-panel]') ?? null
  );
}

// What each panel last showed, so a list reload refills it only when the row changed
const shownJson = new WeakMap<HTMLElement, string>();

function showInPanel(
  panel: HTMLElement,
  trigger: HTMLElement,
  { focus = true, announce = false } = {}
): void {
  const data = readRowSheetData(trigger);
  if (!data) return;
  const opening = panel.hidden;
  const topBefore = trigger.getBoundingClientRect().top;
  fillRowSheet(panel, trigger, data);
  shownJson.set(panel, trigger.dataset.rowSheet ?? '');
  panel.dataset.rowId = data.id;
  panel.dataset.rowIndex = String(panelRows(panel).indexOf(trigger));
  markExpanded(trigger);
  panel.hidden = false;
  if (opening) keepInPlace(trigger, topBefore);
  const status = panel.querySelector('[data-row-panel-status]');
  if (status) status.textContent = announce ? `${data.title}, ${data.signedAmount}` : '';
  if (focus) panel.focus({ preventScroll: true });
}

/** Opening or closing the panel reflows the narrower list; scroll so `row` stays under the pointer. */
function keepInPlace(row: HTMLElement, topBefore: number): void {
  const shift = row.getBoundingClientRect().top - topBefore;
  if (shift === 0) return;
  const scroller = row.closest<HTMLElement>('[data-scroll-container]');
  if (scroller) scroller.scrollBy(0, shift);
  else window.scrollBy(0, shift);
}

/** The rendered rows the panel's list offers, in order; hidden and pending-delete rows have no box. */
function panelRows(panel: HTMLElement): HTMLElement[] {
  const host = panel.closest('[data-row-panel-host]');
  if (!host) return [];
  return Array.from(
    host.querySelectorAll<HTMLElement>('[data-transaction-card] [data-row-open]')
  ).filter((row) => row.getClientRects().length > 0);
}

function shownRow(panel: HTMLElement): HTMLElement | null {
  const { rowId } = panel.dataset;
  if (!rowId) return null;
  return (
    panelRows(panel).find(
      (row) => row.closest<HTMLElement>('[data-transaction-card]')?.dataset.transactionId === rowId
    ) ?? null
  );
}

function closeRowPanel(panel: HTMLElement, { returnFocus = true } = {}): void {
  if (panel.hidden) return;
  const row = shownRow(panel);
  const topBefore = row?.getBoundingClientRect().top ?? 0;
  panel.hidden = true;
  delete panel.dataset.rowId;
  delete panel.dataset.rowIndex;
  clearExpandedRows();
  if (row) keepInPlace(row, topBefore);
  if (returnFocus) row?.focus();
}

/** Closes any open docked panel, for a mode in which rows stop opening details. */
export function closeOpenRowPanel(): void {
  document
    .querySelectorAll<HTMLElement>('[data-row-panel]')
    .forEach((panel) => closeRowPanel(panel, { returnFocus: false }));
}

/**
 * Closes the panel showing `transactionId` once it is deleted, before the list reloads, so a
 * failed reload can't leave its Edit and Delete live. Focus moves to the row that will replace it.
 */
export function closeRowPanelFor(transactionId: string): void {
  document.querySelectorAll<HTMLElement>('[data-row-panel]:not([hidden])').forEach((panel) => {
    if (panel.dataset.rowId !== transactionId) return;
    const hadFocus = panel.contains(document.activeElement);
    const rows = panelRows(panel);
    const row = shownRow(panel);
    const index = row ? rows.indexOf(row) : -1;
    closeRowPanel(panel, { returnFocus: false });
    if (!hadFocus || index === -1) return;
    (rows[index + 1] ?? rows[index - 1])?.focus();
    // The reload replaces that row too; syncRowPanel then focuses whichever row took this place
    panel.dataset.refocusIndex = String(index);
  });
}

function refocusAfterDelete(panel: HTMLElement): void {
  const index = panel.dataset.refocusIndex;
  if (index === undefined) return;
  delete panel.dataset.refocusIndex;
  const active = document.activeElement;
  if (active && active !== document.body && active.isConnected) return;
  const rows = panelRows(panel);
  rows[Math.min(Number(index), rows.length - 1)]?.focus();
}

/** After a list reload: show the same transaction from its new row, or close if it left the list. */
export function syncRowPanel(): void {
  syncRowDisclosure();
  document.querySelectorAll<HTMLElement>('[data-row-panel]').forEach(refocusAfterDelete);
  document.querySelectorAll<HTMLElement>('[data-row-panel]:not([hidden])').forEach((panel) => {
    const hadFocus = panel.contains(document.activeElement);
    const row = shownRow(panel);
    if (!row) {
      const index = Number(panel.dataset.rowIndex ?? 0);
      closeRowPanel(panel, { returnFocus: false });
      // A delete from the panel: the row that took its place gets focus, not the page
      if (hadFocus) {
        const rows = panelRows(panel);
        rows[Math.min(index, rows.length - 1)]?.focus();
      }
      return;
    }
    if (shownJson.get(panel) === row.dataset.rowSheet) markExpanded(row);
    else showInPanel(panel, row, { focus: false });
    // A refill that turns the row read-only hides the focused action
    if (hadFocus && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true });
  });
}

function stepRow(panel: HTMLElement, from: HTMLElement | null, step: 1 | -1): HTMLElement | null {
  const rows = panelRows(panel);
  const index = from ? rows.indexOf(from) : -1;
  return index === -1 ? null : (rows[index + step] ?? null);
}

function hasOpenPopover(): boolean {
  try {
    return document.querySelector(':popover-open') !== null;
  } catch {
    return false;
  }
}

/** Whether Escape on `target` is someone else's: an overlay on top, or a field that uses it. */
export function escapeBelongsElsewhere(target: Element): boolean {
  if (document.querySelector('dialog[open], .drawer-open') || hasOpenPopover()) return true;
  // A search field clears its text; an open combobox closes its list
  if (target.matches('input[type="search"]') && (target as HTMLInputElement).value !== '') {
    return true;
  }
  return target.matches('[role="combobox"][aria-expanded="true"], input[aria-expanded="true"]');
}

/** Escape closes the open panel from anywhere on the page, the search box included. */
function closePanelOnEscape(event: KeyboardEvent, target: HTMLElement): void {
  if (event.isComposing) return;
  const panel = document.querySelector<HTMLElement>('[data-row-panel]:not([hidden])');
  if (!panel || escapeBelongsElsewhere(target)) return;
  event.preventDefault();
  // Focus goes back to the row only from the list and panel; a field elsewhere keeps it
  const fromListOrPanel =
    target === document.body || !!panel.closest('[data-row-panel-host]')?.contains(target);
  closeRowPanel(panel, { returnFocus: fromListOrPanel });
}

function handlePanelKeydown(event: KeyboardEvent): void {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  if (!(event.target instanceof HTMLElement)) return;
  if (event.key === 'Escape') {
    closePanelOnEscape(event, event.target);
    return;
  }
  const host = event.target.closest('[data-row-panel-host]');
  const panel = host?.querySelector<HTMLElement>('[data-row-panel]');
  if (!panel || panel.hidden) return;
  if ((event.key !== 'ArrowDown' && event.key !== 'ArrowUp') || event.shiftKey) return;
  const onRow = event.target.matches('[data-row-open]');
  if (!onRow && !panel.contains(event.target)) return;
  if (event.target.closest('input, select, textarea, [contenteditable]')) return;
  const next = stepRow(
    panel,
    onRow ? event.target : shownRow(panel),
    event.key === 'ArrowDown' ? 1 : -1
  );
  if (!next) return;
  event.preventDefault();
  next.scrollIntoView({ block: 'nearest' });
  // From a row, focus walks the list; from the panel it stays there and the new row is announced
  if (onRow) next.focus({ preventScroll: true });
  showInPanel(panel, next, { focus: false, announce: !onRow });
}

const boundDocuments = new WeakSet<Document>();

/** Registers the docked panel's document listeners once; they re-query the DOM on every event. */
export function initRowPanel(): void {
  if (boundDocuments.has(document)) return;
  boundDocuments.add(document);
  document.addEventListener('keydown', handlePanelKeydown);
  document.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    const panel = event.target
      .closest('[data-row-panel-close]')
      ?.closest<HTMLElement>('[data-row-panel]');
    if (panel) closeRowPanel(panel);
  });
  // Below lg the panel's column is gone; the row opens the sheet again
  window.matchMedia(LG_MEDIA_QUERY).addEventListener('change', (event) => {
    if (!event.matches) {
      document
        .querySelectorAll<HTMLElement>('[data-row-panel]')
        .forEach((panel) =>
          closeRowPanel(panel, { returnFocus: panel.contains(document.activeElement) })
        );
    }
    syncRowDisclosure();
  });
  // Rows arrive server-rendered for the sheet, on first load and after each soft navigation
  document.addEventListener('astro:page-load', syncRowDisclosure);
  syncRowDisclosure();
}
