/**
 * On phone-layout rows, a tap anywhere on the row does what the row's own controls do:
 * in select mode it toggles the row's checkbox, otherwise it opens the row's actions menu.
 * Keyboard users reach both through the checkbox and the "Transaction actions" button.
 */

const OWN_CONTROLS = 'a, button, input, label, select, textarea, [popover], [data-swipe-actions]';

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

  document.addEventListener('click', (event) => {
    if (dismissedMenu || !(event.target instanceof Element)) return;
    // Selecting text inside a row is not a tap.
    if (window.getSelection()?.toString()) return;
    rowTapTarget(event.target)?.click();
  });
}
