/**
 * Account row actions on the accounts list: one delegated listener, so rows from a partial
 * reload work without per-row binding. Each button carries the account data its dialog needs.
 */

import { isValidCurrency, type Currency } from '@/lib/constants/currency';
import { onPageReady } from '@/lib/page-lifecycle.client';

const ACTIONS = [
  ['data-update-value-account', 'open-account-update-value'],
  ['data-edit-account', 'open-account-form'],
  ['data-history-account', 'open-account-history'],
  ['data-close-account', 'open-account-close'],
] as const;

/** The event and detail a row action button opens, or null for anything else. */
export function accountActionEvent(
  button: HTMLElement
): { name: string; detail: Record<string, unknown> } | null {
  const match = ACTIONS.find(([attribute]) => button.hasAttribute(attribute));
  if (!match) return null;
  const [attribute, name] = match;
  const id = button.getAttribute(attribute);
  if (!id) return null;

  const rawCurrency = button.dataset.accountCurrency;
  const currency: Currency = rawCurrency && isValidCurrency(rawCurrency) ? rawCurrency : 'IDR';
  const detail: Record<string, unknown> = {
    id,
    name: button.dataset.accountName || 'Account',
    currency,
    balance: Number(button.dataset.accountBalance || '0'),
  };
  if (attribute !== 'data-update-value-account') detail.type = button.dataset.accountType || '';
  if (attribute === 'data-edit-account') {
    detail.categoryId = button.dataset.accountCategoryId || '';
    detail.categoryName = button.dataset.accountCategoryName || '';
    detail.ownerId = button.dataset.accountOwnerId || '';
    detail.statementDay = button.dataset.accountStatementDay || '';
    detail.dueDay = button.dataset.accountDueDay || '';
  }
  return { name, detail };
}

// A row's own buttons, and the same buttons in its docked panel or sheet
const SELECTOR = ACTIONS.flatMap(([attribute]) => [
  `[data-account-row] [${attribute}]`,
  `[data-account-details] [${attribute}]`,
]).join(', ');

export function initAccountRowActions(): void {
  onPageReady((signal) => {
    document.addEventListener(
      'click',
      (event) => {
        const button =
          event.target instanceof Element ? event.target.closest<HTMLElement>(SELECTOR) : null;
        const action = button ? accountActionEvent(button) : null;
        if (!action) return;
        event.preventDefault();
        document.dispatchEvent(new CustomEvent(action.name, { detail: action.detail }));
      },
      { signal }
    );
  });
}
