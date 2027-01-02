/**
 * Tapping an account row opens its details: docked beside the list from lg (the list narrows,
 * like the Transactions panel), a bottom sheet below. Both are filled from the row's
 * `data-account-sheet`; their buttons carry the same attributes as the row's own actions.
 */

import { onPageReady } from '@/lib/page-lifecycle.client';
import type { AccountSheetData } from '@/lib/utils/account-row';
import type { AccountRowActions } from '@/lib/accounts/row-actions';
import type { DepositDialogData } from '@/lib/accounts/deposit-row';

export type AccountDetailsData = AccountSheetData &
  AccountRowActions & { deposit?: DepositDialogData | null };

const ACTION_TARGETS = ['data-pay-card-bill', 'data-transfer-to'];
const GRID_COLUMNS = ['grid-cols-1', 'grid-cols-2', 'grid-cols-3', 'grid-cols-4'];

export const ACCOUNT_PANEL_ID = 'account-row-panel';
export const ACCOUNT_SHEET_ID = 'account-row-sheet';
const DOCK_QUERY = '(min-width: 64rem)';

let activeTrigger: HTMLElement | null = null;
let openAccountId: string | null = null;

function field(root: HTMLElement, name: string): HTMLElement | null {
  return root.querySelector<HTMLElement>(`[data-account-field="${name}"]`);
}

function setAttributes(element: HTMLElement | null, attributes: Record<string, string>): void {
  if (!element) return;
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
}

const OPTIONAL_FIELDS = [
  'valueLabel',
  'price',
  'lineFirst',
  'lineLast',
  'lineChange',
  'lineText',
] as const;

function fillFromRow(root: HTMLElement, row: Element | null | undefined, isUp: boolean): void {
  const line = row?.querySelector('[data-history-line]');
  const figure = root.querySelector<HTMLElement>('[data-account-line]');
  if (figure) {
    figure.hidden = !line;
    figure.toggleAttribute('data-up', isUp);
  }
  root
    .querySelector('[data-account-line-slot]')
    ?.replaceChildren(...(line ? [line.cloneNode(true)] : []));
  const bond = row?.querySelector<HTMLTemplateElement>('template[data-bond-template]');
  root
    .querySelector('[data-bond-slot]')
    ?.replaceChildren(...(bond ? [document.importNode(bond.content, true)] : []));
}

/** Fills a details host (panel or sheet) with one account. */
export function fillAccountDetails(
  root: HTMLElement,
  data: AccountDetailsData,
  trigger?: HTMLElement
): void {
  fillFromRow(root, trigger?.closest('[data-account-row]'), data.lineUp === true);
  for (const key of OPTIONAL_FIELDS) {
    const text = field(root, key);
    if (!text) continue;
    text.textContent = data[key] ?? '';
    text.hidden = !data[key];
  }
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
  const updateAttributes = { ...shared, 'data-update-value-account': data.id };
  setAttributes(action('update'), updateAttributes);
  setAttributes(action('opening'), updateAttributes);
  const pay = action('pay');
  for (const name of ACTION_TARGETS) pay?.removeAttribute(name);
  setAttributes(
    pay,
    data.payBill
      ? { 'data-pay-card-bill': JSON.stringify(data.payBill) }
      : { 'data-transfer-to': data.id }
  );
  setAttributes(action('transfer'), { 'data-transfer-from': data.id });
  setAttributes(action('edit'), {
    ...shared,
    'data-edit-account': data.id,
    'data-account-type': data.type,
    'data-account-category-id': data.categoryId,
    'data-account-category-name': data.categoryLabel,
    'data-account-owner-id': data.ownerId,
    'data-account-statement-day': data.statementDay,
    'data-account-due-day': data.dueDay,
  });
  setAttributes(action('history'), {
    href: `${data.href}${data.href.includes('?') ? '&' : '?'}tab=balance-history`,
  });
  setAttributes(action('close'), {
    ...shared,
    'data-close-account': data.id,
    'data-account-type': data.categoryLabel,
  });

  const deposit = data.canChange ? (data.deposit ?? null) : null;
  const depositJson = deposit ? JSON.stringify(deposit) : '';
  setAttributes(action('rollover'), { 'data-deposit-rollover': depositJson });
  setAttributes(action('deposit-close'), { 'data-deposit-close': depositJson });
  const depositActions = root.querySelector<HTMLElement>('[data-deposit-actions]');
  if (depositActions) depositActions.hidden = !deposit;

  const isCard = data.primary === 'pay';
  const shown: Record<string, boolean> = {
    pay: data.canChange && isCard,
    update: data.canChange && !isCard,
    transfer: data.canChange && !isCard,
    edit: data.canChange,
    history: true,
    opening: data.canChange && isCard,
    close: data.canChange && !deposit,
  };
  for (const [kind, visible] of Object.entries(shown)) {
    const button = action(kind);
    if (button) button.hidden = !visible;
  }
  const changes = root.querySelector<HTMLElement>('[data-account-changes]');
  if (changes) {
    const columns = ['pay', 'update', 'transfer', 'edit', 'history'].filter((kind) => shown[kind]);
    changes.classList.remove(...GRID_COLUMNS);
    changes.classList.add(GRID_COLUMNS[columns.length - 1]);
  }
}

function panel(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-account-panel-host] [data-account-panel]');
}

/** Shuts the docked panel; after a reload the rows are new, so focus has nowhere to go back to. */
export function closeAccountPanel({ restoreFocus = true } = {}): void {
  openAccountId = null;
  const docked = panel();
  if (!docked || docked.hidden) return;
  docked.hidden = true;
  activeTrigger?.setAttribute('aria-expanded', 'false');
  if (restoreFocus && activeTrigger?.isConnected) activeTrigger.focus();
  activeTrigger = null;
}

export function syncAccountPanel(): void {
  const docked = panel();
  if (!docked || docked.hidden || !openAccountId) return;
  const trigger = document.querySelector<HTMLElement>(
    `[data-account-row="${openAccountId}"] [data-account-open]`
  );
  const data = trigger ? readData(trigger) : null;
  if (!trigger || !data) {
    closeAccountPanel({ restoreFocus: false });
    return;
  }
  const hadFocus = docked.contains(document.activeElement);
  fillAccountDetails(docked, data, trigger);
  if (hadFocus && !docked.contains(document.activeElement)) docked.focus({ preventScroll: true });
  trigger.setAttribute('aria-controls', ACCOUNT_PANEL_ID);
  trigger.setAttribute('aria-expanded', 'true');
  activeTrigger = trigger;
}

function readData(trigger: HTMLElement): AccountDetailsData | null {
  try {
    return JSON.parse(trigger.dataset.accountSheet ?? '') as AccountDetailsData;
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
    fillAccountDetails(docked, data, trigger);
    docked.hidden = false;
    trigger.setAttribute('aria-controls', ACCOUNT_PANEL_ID);
    trigger.setAttribute('aria-expanded', 'true');
    activeTrigger = trigger;
    openAccountId = data.id;
    docked.focus({ preventScroll: true });
    return;
  }
  const sheet = document.getElementById(ACCOUNT_SHEET_ID);
  if (!(sheet instanceof HTMLDialogElement)) return;
  fillAccountDetails(sheet, data, trigger);
  // Focus first, so closing the sheet returns focus to the row
  trigger.focus({ preventScroll: true });
  sheet.showModal();
}

export function initAccountRowPanel(): void {
  onPageReady((signal) => {
    activeTrigger = null;
    openAccountId = null;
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
