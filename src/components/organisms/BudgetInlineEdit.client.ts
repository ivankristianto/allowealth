import { csrfFetch } from '@/lib/csrf-client';
import type { PastSpendingChoice } from '@/lib/budget/past-spending';
import type { Currency } from '@/lib/constants/currency';
import {
  attachAmountFormatter,
  formatStoredAmount,
  stripAmountFormatting,
  type AmountFormatterHandle,
} from '@/lib/formatting/amount-input';
import { addToast } from '@/lib/stores/toastStore';
import { readViewport } from '@/lib/ui/popover.client';

const TRIGGER_GAP = 4;
const VIEWPORT_MARGIN = 8;
const MAX_WHOLE_DIGITS = 15;
const SAVE_FAILED = 'The budget was not saved. Try again.';
const PAST_SPENDING_HINT = 'What you spent before. Press one to use it.';
const NO_HISTORY_HINT = 'There is no spending from earlier months to show yet.';

interface ActiveEdit {
  popover: HTMLElement;
  input: HTMLInputElement;
  trigger: HTMLElement;
  categoryId: string;
  budgetId: string;
  formatter: AmountFormatterHandle;
  listeners: AbortController;
}

let activeEdit: ActiveEdit | null = null;

export function validateBudgetAmount(value: string): { valid: boolean; error?: string } {
  if (!value || value.trim() === '') {
    return { valid: false, error: 'Type an amount first. 0 is fine.' };
  }
  const amount = Number(value);
  if (isNaN(amount)) return { valid: false, error: 'Type the amount in numbers.' };
  if (amount < 0) return { valid: false, error: 'The amount must be 0 or more.' };
  if (value.trim().split('.')[0]!.length > MAX_WHOLE_DIGITS) {
    return { valid: false, error: `Use ${MAX_WHOLE_DIGITS} digits or fewer.` };
  }
  return { valid: true };
}

export function refusalReason(body: unknown): string {
  const error = (body as { error?: { message?: string; details?: { message?: string }[] } } | null)
    ?.error;
  return error?.details?.[0]?.message || error?.message || SAVE_FAILED;
}

export function matchesAmount(typed: string, amount: string): boolean {
  return typed.trim() !== '' && Number(typed) === Number(amount);
}

const budgetContainer = () => document.querySelector<HTMLElement>('[data-budget-container]');

const budgetCurrency = (): Currency =>
  (budgetContainer()?.dataset.currency as Currency | undefined) ?? 'IDR';

function budgetIdOf(categoryId: string): string | null {
  const categories = JSON.parse(budgetContainer()?.dataset.expenseCategories ?? '[]') as Array<{
    id: string;
    budget_id?: string;
  }>;
  return categories.find(({ id }) => id === categoryId)?.budget_id || null;
}

const budgetRow = (categoryId: string) =>
  document.querySelector<HTMLElement>(
    `[data-budget-table-row][data-category-id="${CSS.escape(categoryId)}"]`
  );

function positionPopover({ popover, trigger }: ActiveEdit): void {
  const anchor = trigger.getBoundingClientRect();
  const { offsetWidth: width, offsetHeight: height } = popover;
  const viewport = readViewport();
  const visible = window.visualViewport;
  const visibleTop = visible?.offsetTop ?? 0;
  const visibleBottom = visibleTop + (visible?.height ?? viewport.height);
  const highest = Math.max(viewport.insetTop, visibleTop) + VIEWPORT_MARGIN;
  const lowest =
    Math.min(viewport.height - viewport.insetBottom, visibleBottom) - VIEWPORT_MARGIN - height;
  const below = anchor.bottom + TRIGGER_GAP;
  const above = anchor.top - TRIGGER_GAP - height;
  const preferred = below > lowest && above >= highest ? above : below;
  const furthestRight = viewport.width - VIEWPORT_MARGIN - width;

  popover.style.top = `${Math.max(highest, Math.min(preferred, lowest))}px`;
  popover.style.left = `${Math.max(VIEWPORT_MARGIN, Math.min(anchor.right - width, furthestRight))}px`;
}

function showError({ popover, input }: ActiveEdit, message: string): void {
  const error = popover.querySelector<HTMLElement>('[data-field-error]');
  if (error) {
    error.textContent = message;
    error.hidden = !message;
  }
  input.setAttribute('aria-invalid', String(message !== ''));
}

function markMatchingAmounts({ popover, input }: ActiveEdit): void {
  const typed = stripAmountFormatting(input.value, budgetCurrency());
  popover.querySelectorAll<HTMLElement>('[data-past-amount]').forEach((button) => {
    button.ariaPressed = String(matchesAmount(typed, button.dataset.pastAmount ?? ''));
  });
}

function renderPastSpending(popover: HTMLElement, choices: PastSpendingChoice[]): void {
  const template = popover.querySelector<HTMLTemplateElement>('[data-past-spending-template]');
  const buttons = choices.map(({ label, amount, text }) => {
    const button = template!.content.cloneNode(true) as DocumentFragment;
    button.querySelector<HTMLElement>('[data-past-amount]')!.dataset.pastAmount = amount;
    button.querySelector('[data-past-label]')!.textContent = label;
    button.querySelector('[data-past-text]')!.textContent = text;
    return button;
  });
  const list = popover.querySelector<HTMLElement>('[data-past-spending-list]')!;
  list.replaceChildren(...buttons);
  list.hidden = choices.length === 0;
  popover.querySelector('[data-past-spending-hint]')!.textContent = choices.length
    ? PAST_SPENDING_HINT
    : NO_HISTORY_HINT;
}

function openEditPopover(trigger: HTMLElement, categoryId: string): void {
  cancelEditMode();
  const popover = document.querySelector<HTMLElement>('[data-budget-edit-popover]');
  const input = popover?.querySelector<HTMLInputElement>('[data-amount-input]');
  const row = budgetRow(categoryId);
  const budgetId = budgetIdOf(categoryId);
  if (!popover || !input || !row || !budgetId) {
    addToast('Could not find budget to edit. Try refreshing the page.', 'error');
    return;
  }

  popover.querySelector('label')!.textContent = `${row.dataset.categoryName} budget`;
  renderPastSpending(popover, JSON.parse(row.dataset.pastSpending ?? '[]'));
  input.value = formatStoredAmount(trigger.dataset.budgetRaw || '0', budgetCurrency());

  const listeners = new AbortController();
  const edit: ActiveEdit = {
    popover,
    input,
    trigger,
    categoryId,
    budgetId,
    formatter: attachAmountFormatter(input, budgetCurrency()),
    listeners,
  };
  activeEdit = edit;
  setSaving(edit, false);
  showError(edit, '');
  markMatchingAmounts(edit);
  popover.showPopover();
  positionPopover(edit);
  input.focus();
  input.select();

  const { signal } = listeners;
  const reposition = () => positionPopover(edit);
  window.addEventListener('resize', reposition, { signal });
  window.visualViewport?.addEventListener('resize', reposition, { signal });
  input.addEventListener(
    'input',
    () => {
      showError(edit, '');
      markMatchingAmounts(edit);
    },
    { signal }
  );
  popover.addEventListener('click', (event) => handlePopoverClick(edit, event), { signal });
  popover.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Enter' && event.target === input) {
        event.preventDefault();
        void save(edit);
      } else if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        cancelEditMode();
      }
    },
    { signal }
  );
  popover.addEventListener(
    'toggle',
    (event) => {
      if (event.newState === 'closed' && !popover.matches(':popover-open')) cancelEditMode();
    },
    { signal }
  );
}

function handlePopoverClick(edit: ActiveEdit, event: MouseEvent): void {
  const button = (event.target as Element).closest<HTMLButtonElement>('button');
  if (!button) return;
  if (button.hasAttribute('data-inline-edit-cancel')) {
    cancelEditMode();
  } else if (button.hasAttribute('data-inline-edit-save')) {
    void save(edit);
  } else if (button.dataset.pastAmount !== undefined) {
    edit.input.value = formatStoredAmount(button.dataset.pastAmount, budgetCurrency());
    showError(edit, '');
    markMatchingAmounts(edit);
  }
}

export function cancelEditMode(): void {
  const edit = activeEdit;
  if (!edit) return;
  activeEdit = null;
  edit.listeners.abort();
  edit.formatter.cleanup();
  const focused = document.activeElement;
  const returnFocus = focused === document.body || edit.popover.contains(focused);
  if (edit.popover.matches(':popover-open')) edit.popover.hidePopover();
  if (returnFocus) edit.trigger.focus();
}

function setSaving({ popover }: ActiveEdit, saving: boolean): void {
  popover
    .querySelectorAll<HTMLInputElement | HTMLButtonElement>('input, button')
    .forEach((control) => (control.disabled = saving));
  popover.querySelector('[data-inline-edit-save]')!.textContent = saving ? 'Saving...' : 'Save';
}

function refuse(edit: ActiveEdit, message: string): void {
  showError(edit, message);
  positionPopover(edit);
  edit.input.focus();
}

async function save(edit: ActiveEdit): Promise<void> {
  const { budgetId, categoryId } = edit;
  const amount = stripAmountFormatting(edit.input.value, budgetCurrency());
  const { valid, error = '' } = validateBudgetAmount(amount);
  if (!valid) {
    refuse(edit, error);
    return;
  }

  setSaving(edit, true);
  try {
    const response = await csrfFetch(`/api/budgets/${budgetId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ budget_amount: amount }),
    });
    if (!response.ok) {
      throw new Error(refusalReason(await response.json().catch(() => null)));
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : SAVE_FAILED;
    if (activeEdit !== edit) {
      addToast(message, 'error');
      return;
    }
    setSaving(edit, false);
    refuse(edit, message);
    return;
  }

  addToast('Budget updated successfully!', 'success');
  if (activeEdit === edit) cancelEditMode();
  document.dispatchEvent(
    new CustomEvent('budget-updated', { detail: { categoryId, budgetId, budgetAmount: amount } })
  );
}

function handleEditableClick(event: Event): void {
  const trigger = (event.target as HTMLElement).closest<HTMLElement>('[data-budget-editable]');
  const categoryId = trigger?.dataset.budgetEditable;
  if (!trigger || !categoryId) return;
  event.stopPropagation();
  openEditPopover(trigger, categoryId);
}

export function setupInlineEditHandlers(): void {
  budgetContainer()?.addEventListener('click', handleEditableClick);
}

export function cleanupInlineEdit(): void {
  cancelEditMode();
  budgetContainer()?.removeEventListener('click', handleEditableClick);
}

document.addEventListener('astro:before-swap', cancelEditMode);
