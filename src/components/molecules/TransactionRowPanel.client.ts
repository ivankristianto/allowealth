import { LG_MEDIA_QUERY } from '@/lib/constants/breakpoints';
import { onPageReady } from '@/lib/page-lifecycle.client';
import {
  clearExpandedRows,
  fillRowSheet,
  markExpanded,
  openRowSheet,
  readRowSheetData,
  ROW_SHEET_ID,
} from './TransactionRowSheet.client';

export const ROW_PANEL_ID = 'transaction-row-panel';

export interface DockedPanel {
  panel: HTMLElement;
  host: Element;
  triggers: HTMLElement[];
  shown: HTMLElement | null;
  show: (trigger: HTMLElement, options: { announce: boolean }) => void;
  close: (options: { returnFocus: boolean }) => void;
}

export function syncDisclosure(trigger: Element, panelId: string | null): void {
  if (panelId) {
    trigger.removeAttribute('aria-haspopup');
    trigger.setAttribute('aria-controls', panelId);
    if (!trigger.hasAttribute('aria-expanded')) trigger.setAttribute('aria-expanded', 'false');
    return;
  }
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.removeAttribute('aria-controls');
  if (trigger.getAttribute('aria-expanded') === 'false') trigger.removeAttribute('aria-expanded');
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
      } else {
        syncDisclosure(row, docked ? panel.id : null);
      }
    });
  });
}

/** Shows the tapped row in its docked panel, if it has one from lg; false leaves it to the sheet. */
export function openRowPanel(trigger: HTMLElement): boolean {
  const panel = dockedPanelFor(trigger);
  if (!panel) return false;
  // The row is a disclosure from lg: activating the expanded one collapses it
  if (!panel.hidden && shownRow(panel) === trigger) closeRowPanel(panel);
  else showInPanel(panel, trigger);
  return true;
}

export function openRowDetails(trigger: HTMLElement): void {
  if (!openRowPanel(trigger)) openRowSheet(trigger);
}

function dockedPanelFor(trigger: HTMLElement): HTMLElement | null {
  if (!window.matchMedia(LG_MEDIA_QUERY).matches) return null;
  return (
    trigger.closest('[data-row-panel-host]')?.querySelector<HTMLElement>('[data-row-panel]') ?? null
  );
}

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
export function keepInPlace(row: HTMLElement, topBefore: number): void {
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
      if (hadFocus) {
        const rows = panelRows(panel);
        rows[Math.min(index, rows.length - 1)]?.focus();
      }
      return;
    }
    // Refill only when the row changed; fillRowSheet keeps what it showed in data-row-data
    if (panel.dataset.rowData === row.dataset.rowSheet) markExpanded(row);
    else showInPanel(panel, row, { focus: false });
    // A refill that turns the row read-only hides the focused action
    if (hadFocus && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true });
  });
}

function liftIntoView(panel: HTMLElement): void {
  panel.style.translate = '';
  if (panel.hidden) return;
  const { top, bottom } = panel.getBoundingClientRect();
  const style = getComputedStyle(panel);
  const overflow = bottom + parseFloat(style.scrollMarginBottom) - window.innerHeight;
  const lift = Math.min(overflow, top - parseFloat(style.top));
  if (lift > 0) panel.style.translate = `0 ${-lift}px`;
}

function liftPanelsIntoView(signal: AbortSignal): void {
  const panels = document.querySelectorAll<HTMLElement>('[data-row-panel-lift]');
  if (panels.length === 0) return;
  const liftAll = () => panels.forEach(liftIntoView);
  const resizes = new ResizeObserver(liftAll);
  panels.forEach((panel) => resizes.observe(panel));
  signal.addEventListener('abort', () => resizes.disconnect());
  document.addEventListener('scroll', liftAll, { capture: true, passive: true, signal });
  window.addEventListener('resize', liftAll, { signal });
}

function hasOpenPopover(): boolean {
  try {
    return document.querySelector(':popover-open') !== null;
  } catch {
    return false;
  }
}

function escapeBelongsElsewhere(target: Element): boolean {
  if (document.querySelector('dialog[open], .drawer-open') || hasOpenPopover()) return true;
  // A hand-rolled menu or listbox closes itself first, so its trigger already reads collapsed
  if (target.closest('[role="menu"], [role="listbox"]')) return true;
  // A search field clears its text; an open combobox closes its list
  if (target.matches('input[type="search"]') && (target as HTMLInputElement).value !== '') {
    return true;
  }
  return target.matches('[role="combobox"][aria-expanded="true"], input[aria-expanded="true"]');
}

export function handleDockedPanelKey(event: KeyboardEvent, docked: DockedPanel): void {
  const { target } = event;
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  if (!(target instanceof HTMLElement)) return;
  const inHost = docked.host.contains(target);
  if (event.key === 'Escape') {
    if (event.isComposing || escapeBelongsElsewhere(target)) return;
    event.preventDefault();
    docked.close({ returnFocus: target === document.body || inHost });
    return;
  }
  if ((event.key !== 'ArrowDown' && event.key !== 'ArrowUp') || event.shiftKey || !inHost) return;
  const onRow = docked.triggers.includes(target);
  if (!onRow && !docked.panel.contains(target)) return;
  if (target.closest('input, select, textarea, [contenteditable]')) return;
  const index = docked.triggers.indexOf(onRow ? target : docked.shown!);
  const next = docked.triggers[index + (event.key === 'ArrowDown' ? 1 : -1)];
  if (index < 0 || !next) return;
  event.preventDefault();
  next.scrollIntoView({ block: 'nearest' });
  if (onRow) next.focus({ preventScroll: true });
  docked.show(next, { announce: !onRow });
}

function handlePanelKeydown(event: KeyboardEvent): void {
  const panel = document.querySelector<HTMLElement>('[data-row-panel]:not([hidden])');
  const host = panel?.closest('[data-row-panel-host]');
  if (!panel || !host) return;
  handleDockedPanelKey(event, {
    panel,
    host,
    triggers: panelRows(panel),
    shown: shownRow(panel),
    show: (row, { announce }) => showInPanel(panel, row, { focus: false, announce }),
    close: (options) => closeRowPanel(panel, options),
  });
}

/** Binds the docked panel's document listeners for each page; they re-query the DOM on every event. */
export function initRowPanel(): void {
  onPageReady((signal) => {
    liftPanelsIntoView(signal);
    document.addEventListener('keydown', handlePanelKeydown, { signal });
    document.addEventListener(
      'click',
      (event) => {
        if (!(event.target instanceof Element)) return;
        const panel = event.target
          .closest('[data-row-panel-close]')
          ?.closest<HTMLElement>('[data-row-panel]');
        if (panel) closeRowPanel(panel);
      },
      { signal }
    );
    // The modal sheet's rows go back to their docked semantics once it closes
    document.addEventListener(
      'close',
      (event) => {
        if (event.target instanceof Element && event.target.id === ROW_SHEET_ID) {
          queueMicrotask(syncRowDisclosure);
        }
      },
      { capture: true, signal }
    );
    // Below lg the panel's column is gone; the row opens the sheet again
    window.matchMedia(LG_MEDIA_QUERY).addEventListener(
      'change',
      (event) => {
        if (!event.matches) {
          document
            .querySelectorAll<HTMLElement>('[data-row-panel]')
            .forEach((panel) =>
              closeRowPanel(panel, { returnFocus: panel.contains(document.activeElement) })
            );
        }
        syncRowDisclosure();
      },
      { signal }
    );
    // Rows arrive server-rendered for the sheet, on first load and after each soft navigation
    syncRowDisclosure();
  });
}
