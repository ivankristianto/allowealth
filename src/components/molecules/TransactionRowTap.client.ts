/**
 * On phone-layout rows, a tap anywhere on the row does what the row's own controls do:
 * in select mode it toggles the row's checkbox, otherwise it opens the row's action sheet.
 * Keyboard users reach both through the checkbox and the "Transaction actions" button.
 */

const OWN_CONTROLS =
  'a, button, input, label, select, textarea, [popover], dialog, [data-swipe-actions]';

function firstRendered<T extends HTMLElement>(root: Element, selector: string): T | null {
  return (
    Array.from(root.querySelectorAll<T>(selector)).find((el) => el.getClientRects().length > 0) ??
    null
  );
}

/** The control a tap on `target` should activate, or null when the tap belongs elsewhere. */
export function rowTapTarget(target: Element): HTMLElement | null {
  if (target.closest(OWN_CONTROLS)) return null;
  const row = target.closest('[data-transaction-card]');
  if (!row) return null;

  // A row swiped open to its Edit/Delete buttons closes on the tap instead.
  const swipeContent = row.querySelector<HTMLElement>('[data-swipe-content]');
  const offset = swipeContent?.style.transform ?? '';
  if (offset !== '' && offset !== 'translateX(0px)') return null;

  if (row.closest('[data-select-mode="true"]')) {
    return firstRendered<HTMLInputElement>(row, 'input[data-bulk-select]');
  }
  return firstRendered<HTMLButtonElement>(row, '[data-row-menu-trigger]');
}

/**
 * Opens a row's action sheet as a modal dialog. The trigger's `command="show-modal"` does the
 * same natively; this covers browsers without invoker commands and taps elsewhere on the row.
 */
export function openRowSheet(trigger: HTMLElement): void {
  const id = trigger.dataset.rowSheetOpen;
  const sheet = id ? document.getElementById(id) : null;
  if (sheet?.tagName !== 'DIALOG' || sheet.hasAttribute('open')) return;
  // A row tap clicks the trigger without focusing it, and the dialog returns focus to whatever had it
  trigger.focus({ preventScroll: true });
  (sheet as HTMLDialogElement).showModal();
}

/** Closes the sheet before the chosen action opens its own drawer or dialog. */
export function closeSheetForAction(target: Element): void {
  if (!target.closest('[data-sheet-action]')) return;
  target.closest<HTMLDialogElement>('dialog[data-row-sheet]')?.close();
}

let initialized = false;

/** Registers one document listener; it serves rows re-rendered by partials too. */
export function initTransactionRowTap(): void {
  if (initialized) return;
  initialized = true;

  // A tap that light-dismisses an open menu should only close it, not open the next one.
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
    const sheetTrigger = event.target.closest<HTMLElement>('[data-row-sheet-open]');
    if (sheetTrigger) {
      openRowSheet(sheetTrigger);
      return;
    }
    if (dismissedMenu) return;
    // Selecting text inside a row is not a tap.
    if (window.getSelection()?.toString()) return;
    rowTapTarget(event.target)?.click();
  });
}
