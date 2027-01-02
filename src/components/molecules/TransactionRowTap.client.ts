/**
 * On phone-layout rows the row itself is a button: in select mode a tap toggles the row's
 * checkbox, otherwise it opens the shared row sheet.
 */

import { openRowDetails } from './TransactionRowPanel.client';

function firstRendered<T extends HTMLElement>(root: Element, selector: string): T | null {
  return (
    Array.from(root.querySelectorAll<T>(selector)).find((el) => el.getClientRects().length > 0) ??
    null
  );
}

/** What a click on `target` should do, or null when the click is not on a row button. */
export function rowTapAction(
  target: Element
): { kind: 'select'; checkbox: HTMLInputElement } | { kind: 'sheet'; trigger: HTMLElement } | null {
  const trigger = target.closest<HTMLElement>('[data-row-open]');
  const row = trigger?.closest('[data-transaction-card]');
  if (!trigger || !row) return null;
  if (row.closest('[data-select-mode="true"]')) {
    const checkbox = firstRendered<HTMLInputElement>(row, 'input[data-bulk-select]');
    return checkbox ? { kind: 'select', checkbox } : null;
  }
  return { kind: 'sheet', trigger };
}

/** Closes the sheet before the chosen action opens its own drawer or dialog. */
export function closeSheetForAction(target: Element): void {
  if (!target.closest('[data-sheet-action]')) return;
  target.closest<HTMLDialogElement>('dialog[data-row-sheet]')?.close();
}

let initialized = false;

/** Registers one document listener; it serves rows re-rendered by partials too. */
export function initTransactionRowTap(): void {
  // Document listeners outlive soft navigations, so one registration serves every page.
  if (initialized) return;
  initialized = true;

  // A tap that light-dismisses an open menu should only close it, not open the sheet.
  let dismissedMenu = false;
  document.addEventListener(
    'pointerdown',
    () => {
      dismissedMenu = document.querySelector(':popover-open') !== null;
    },
    { capture: true }
  );

  document.addEventListener(
    'click',
    (event) => {
      if (event.target instanceof Element) closeSheetForAction(event.target);
    },
    { capture: true }
  );

  document.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    // detail 0 is a keyboard click: no pointerdown came first, so dismissedMenu is stale
    if (dismissedMenu && event.detail !== 0) return;
    const action = rowTapAction(event.target);
    if (action?.kind === 'select') action.checkbox.click();
    else if (action?.kind === 'sheet') openRowDetails(action.trigger);
  });
}
