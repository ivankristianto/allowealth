/**
 * Tapping an account row opens its details: docked beside the list from lg (the list narrows,
 * like the Transactions panel), a bottom sheet below. Both are filled from the row's
 * `data-account-sheet`; their buttons carry the same attributes as the row's own actions.
 */

import { onPageReady } from '@/lib/page-lifecycle.client';
import type { AccountSheetData } from '@/lib/utils/account-row';

export const ACCOUNT_PANEL_ID = 'account-row-panel';
export const ACCOUNT_SHEET_ID = 'account-row-sheet';
const DOCK_QUERY = '(min-width: 64rem)';

let activeTrigger: HTMLElement | null = null;

function field(root: HTMLElement, name: string): HTMLElement | null {
  return root.querySelector<HTMLElement>(`[data-account-field="${name}"]`);
}

function setAttributes(element: HTMLElement | null, attributes: Record<string, string>): void {
  if (!element) return;
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
}

/** Fills a details host (panel or sheet) with one account. */
export function fillAccountDetails(root: HTMLElement, data: AccountSheetData): void {
  const name = field(root, 'name');
  if (name) name.textContent = data.name;
  const meta = field(root, 'meta');
  if (meta) meta.textContent = data.meta;
  const balance = field(root, 'balance');
  if (balance) balance.textContent = data.balanceLabel;
  field(root, 'href')?.setAttribute('href', data.href);

  const check = root.querySelector<HTMLElement>('[data-account-check]');
  if (check) check.hidden = !data.check;
  const checkText = field(root, 'check');
  if (checkText) checkText.textContent = data.check ?? '';

  const shared = {
    'data-account-name': data.name,
    'data-account-currency': data.currency,
    'data-account-balance': String(data.balance),
  };
  const action = (kind: string) =>
    root.querySelector<HTMLElement>(`[data-account-action="${kind}"]`);
  setAttributes(action('update'), { ...shared, 'data-update-value-account': data.id });
  setAttributes(action('edit'), {
    ...shared,
    'data-edit-account': data.id,
    'data-account-type': data.type,
    'data-account-category-id': data.categoryId,
    'data-account-category-name': data.categoryLabel,
    'data-account-owner-id': data.ownerId,
  });
  setAttributes(action('history'), {
    ...shared,
    'data-history-account': data.id,
    'data-account-type': data.categoryLabel,
  });
  setAttributes(action('close'), {
    ...shared,
    'data-close-account': data.id,
    'data-account-type': data.categoryLabel,
  });

  // Past months are snapshots: no changes, but the timeline and the account page stay
  const changes = root.querySelector<HTMLElement>('[data-account-changes]');
  for (const kind of ['update', 'edit', 'close']) {
    const button = action(kind);
    if (button) button.hidden = !data.canChange;
  }
  if (changes) changes.classList.toggle('grid-cols-3', data.canChange);
}

function panel(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-account-panel-host] [data-account-panel]');
}

/** Shuts the docked panel; after a reload the rows are new, so focus has nowhere to go back to. */
export function closeAccountPanel({ restoreFocus = true } = {}): void {
  const docked = panel();
  if (!docked || docked.hidden) return;
  docked.hidden = true;
  activeTrigger?.setAttribute('aria-expanded', 'false');
  if (restoreFocus && activeTrigger?.isConnected) activeTrigger.focus();
  activeTrigger = null;
}

function readData(trigger: HTMLElement): AccountSheetData | null {
  try {
    return JSON.parse(trigger.dataset.accountSheet ?? '') as AccountSheetData;
  } catch {
    return null;
  }
}

function open(trigger: HTMLElement): void {
  const data = readData(trigger);
  if (!data) return;
  const docked = panel();
  if (docked && window.matchMedia(DOCK_QUERY).matches) {
    if (activeTrigger === trigger && !docked.hidden) {
      closeAccountPanel();
      return;
    }
    activeTrigger?.setAttribute('aria-expanded', 'false');
    fillAccountDetails(docked, data);
    docked.hidden = false;
    trigger.setAttribute('aria-controls', ACCOUNT_PANEL_ID);
    trigger.setAttribute('aria-expanded', 'true');
    activeTrigger = trigger;
    docked.focus({ preventScroll: true });
    return;
  }
  const sheet = document.getElementById(ACCOUNT_SHEET_ID);
  if (!(sheet instanceof HTMLDialogElement)) return;
  fillAccountDetails(sheet, data);
  // Focus first, so closing the sheet returns focus to the row
  trigger.focus({ preventScroll: true });
  sheet.showModal();
}

export function initAccountRowPanel(): void {
  onPageReady((signal) => {
    activeTrigger = null;
    document.addEventListener(
      'click',
      (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const trigger = target?.closest<HTMLElement>('[data-account-open]');
        if (trigger) {
          event.preventDefault();
          open(trigger);
          return;
        }
        if (target?.closest('[data-account-panel-close]')) closeAccountPanel();
        // A panel action hands off to its dialog; the sheet steps aside first
        const action = target?.closest('[data-account-sheet] [data-account-action]');
        if (action) action.closest('dialog')?.close();
      },
      { signal }
    );
    document.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Escape') return;
        const docked = panel();
        if (docked && !docked.hidden && docked.contains(document.activeElement)) {
          closeAccountPanel();
        }
      },
      { signal }
    );
    const dock = window.matchMedia(DOCK_QUERY);
    dock.addEventListener(
      'change',
      () => {
        if (!dock.matches) closeAccountPanel({ restoreFocus: false });
      },
      { signal }
    );
  });
}
