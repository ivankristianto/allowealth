import {
  clearConfirmError,
  closeConfirmationModal,
  setConfirmLoading,
} from '@/components/molecules/ConfirmationModal.client';
import { showEntryAccounts } from '@/lib/accounts/entry-account-options.client';
import { DEFAULT_CURRENCY, isValidCurrency, type Currency } from '@/lib/constants/currency';
import { getCsrfHeaders } from '@/lib/csrf-client';
import {
  attachAmountFormatter,
  formatAmountForDisplay,
  stripAmountFormatting,
} from '@/lib/formatting/amount-input';
import { formatCurrency } from '@/lib/formatting/currency-client';
import type { FieldErrors } from '@/lib/forms/field-errors.client';
import { fieldRules } from '@/lib/forms/field-rules.client';
import { farPaymentWarning, savedMessage } from '@/lib/recurring/payment-words';
import { addToast } from '@/lib/stores/toastStore';
import type { RecurringTemplateOutput } from '@/lib/types/recurring';
import { claimOverlayEntry } from '@/lib/ui/overlay-history.client';
import { getWorkspaceToday } from '@/lib/utils/workspace-time.client';
import { recurringScheduleFields, type SavedRecurring } from './recurring-schedule-fields.client';

export type EditedTemplate = RecurringTemplateOutput & SavedRecurring;

export interface RecurringTemplatePrefill {
  name: string;
  type: 'expense' | 'income';
  amount: string;
  currency: string;
  category_id: string;
  account_id: string;
  day_of_month: number;
  start_month: string;
  description?: string;
}

const SAVE_FAILED = 'Could not save. Try again.';
const ANNOUNCE_AFTER_MS = 1000;

const currencyOr = (value: string): Currency => (isValidCurrency(value) ? value : DEFAULT_CURRENCY);

async function responseError(response: Response): Promise<string> {
  const body = await response.json().catch(() => null);
  return body?.error?.message || body?.message || SAVE_FAILED;
}

function confirmFarPayment(next: string | null, signal: AbortSignal): Promise<boolean> {
  const modal = document.getElementById('recurring-far-payment-modal') as HTMLDialogElement;
  const confirm = modal.querySelector<HTMLButtonElement>('[data-confirm-action]');
  modal.querySelector('[data-modal-subtitle]')!.textContent = farPaymentWarning(next);
  clearConfirmError(modal.querySelector<HTMLElement>('[data-confirm-error]'));
  setConfirmLoading(confirm, false);

  return new Promise((resolve) => {
    const asked = new AbortController();
    const listen = { signal: AbortSignal.any([signal, asked.signal]) };
    const close = () => closeConfirmationModal(modal);
    const releaseHistoryEntry = claimOverlayEntry(close);
    let accepted = false;
    confirm?.addEventListener(
      'click',
      () => {
        accepted = true;
        close();
      },
      listen
    );
    modal.querySelector('[data-confirm-cancel]')?.addEventListener('click', close, listen);
    modal.addEventListener('keydown', (event) => event.stopPropagation(), listen);
    modal.addEventListener(
      'close',
      () => {
        asked.abort();
        releaseHistoryEntry();
        resolve(accepted);
      },
      listen
    );
    modal.showModal();
  });
}

export function initRecurringTemplateForm(
  drawer: HTMLElement,
  form: HTMLFormElement,
  signal: AbortSignal
) {
  const field = <T extends HTMLElement = HTMLInputElement>(name: string) =>
    form.elements.namedItem(name) as unknown as T;
  const part = (selector: string) => form.querySelector<HTMLElement>(selector)!;
  const templateId = field('template_id');
  const name = field('name');
  const amount = field('amount');
  const currency = field<HTMLSelectElement>('currency');
  const account = field<HTMLSelectElement>('account_id');
  const category = field<HTMLSelectElement>('category_id');
  const note = field<HTMLTextAreaElement>('description');
  const heading = drawer.querySelector('#recurring-template-drawer-title')!;
  const errorBox = part('[data-template-form-error]');
  const submit = part('[data-template-form-submit]') as HTMLButtonElement;
  const schedule = recurringScheduleFields(form);

  let edited: EditedTemplate | null = null;
  let amountFormatter: ReturnType<typeof attachAmountFormatter> | null = null;
  let announceTimer: ReturnType<typeof setTimeout> | undefined;

  const selectedType = () =>
    form.querySelector<HTMLInputElement>('[name="type"]:checked')!.value as 'expense' | 'income';
  const plainAmount = () => stripAmountFormatting(amount.value, currencyOr(currency.value));

  const unavailable = (select: HTMLSelectElement) =>
    select.selectedOptions[0]?.dataset.unavailable !== undefined;

  const keepUnavailable = (
    select: HTMLSelectElement,
    choice: { id: string; name: string },
    mark: string
  ): void => {
    if (Array.from(select.options).some(({ value }) => value === choice.id)) return;
    const option = new Option(`${choice.name} (${mark})`, choice.id);
    option.dataset.unavailable = '';
    select.append(option);
    if (select.value === '') select.value = choice.id;
  };

  const showTypeChoices = (): void => {
    const type = selectedType();
    form.querySelectorAll('option[data-unavailable]').forEach((option) => option.remove());
    part('[data-account-label]').textContent = type === 'income' ? 'Goes into' : 'Paid from';
    showEntryAccounts(
      account,
      type === 'income' ? 'recurring-income' : 'expense',
      edited?.account.id
    );
    for (const option of category.options) {
      const fits = !option.dataset.type || option.dataset.type === type;
      option.hidden = !fits;
      option.disabled = !fits;
      if (!fits && option.selected) category.value = '';
    }
    if (edited) {
      keepUnavailable(account, edited.account, 'closed');
      if (type === edited.type) keepUnavailable(category, edited.category, 'not in use');
    }
  };

  const errors = (): FieldErrors => {
    const found = schedule.errors();
    if (amount.value && !(Number(plainAmount()) > 0)) found.amount = 'Enter an amount above 0.';
    if (name.value && !name.value.trim()) found.name = 'Enter a name.';
    if (unavailable(account)) found.account_id = 'This account is closed. Choose another account.';
    if (unavailable(category)) {
      found.category_id = 'This category is no longer in use. Choose another one.';
    }
    return found;
  };

  const rules = fieldRules(form, {
    missing: {
      name: 'Enter a name.',
      amount: 'Enter an amount.',
      account_id: 'Choose an account.',
      category_id: 'Choose a category.',
      total_occurrences: 'Enter how many payments in total.',
      next_number: 'Enter the number of the next payment.',
      end_date: 'Choose the last possible day.',
      start_month: 'Choose a month.',
      start_date_input: 'Choose a date.',
    },
    check: errors,
  });

  const showSummary = (announce: boolean): void => {
    schedule.sync();
    const rhythm = schedule.rhythmText();
    const amountText =
      Number(plainAmount()) > 0
        ? formatCurrency(Number(plainAmount()), currencyOr(currency.value), {
            trimZeroFraction: true,
          })
        : '';
    const words = [amountText, rhythm].filter(Boolean).join(' ');
    const first = words.charAt(0).toUpperCase() + words.slice(1);
    const payments = schedule.paymentsText();
    part('[data-summary-amount]').textContent = first;
    part('[data-summary-payments]').textContent = payments;
    clearTimeout(announceTimer);
    if (!announce) return;
    announceTimer = setTimeout(() => {
      part('[data-summary-announcement]').textContent = [first, payments]
        .filter(Boolean)
        .join('. ');
    }, ANNOUNCE_AFTER_MS);
  };

  const showError = (message: string): void => {
    errorBox.textContent = message;
    errorBox.classList.toggle('hidden', message === '');
  };

  const setSaving = (saving: boolean): void => {
    submit.disabled = saving;
    submit.textContent = saving ? 'Saving...' : 'Save';
  };

  const formatAmountAs = (value: Currency): void => {
    amountFormatter?.cleanup();
    amountFormatter = attachAmountFormatter(amount, value);
    amount.dataset.amountCurrency = value;
  };

  const keepSavedCurrency = (saved: string): void => {
    if (Array.from(currency.options).some(({ value }) => value === saved)) return;
    const option = new Option(saved, saved);
    option.dataset.savedOnly = '';
    currency.append(option);
  };

  const fill = (
    values: EditedTemplate | RecurringTemplatePrefill | null,
    accountId = '',
    categoryId = ''
  ): void => {
    form.reset();
    showError('');
    setSaving(false);
    part('[data-summary-announcement]').textContent = '';
    templateId.value = edited?.id ?? '';
    heading.textContent = edited ? 'Edit Recurring' : 'New Recurring';
    currency.querySelector('option[data-saved-only]')?.remove();
    if (values) {
      keepSavedCurrency(values.currency);
      name.value = values.name;
      currency.value = values.currency;
      amount.value = formatAmountForDisplay(values.amount, currencyOr(values.currency));
      note.value = values.description ?? '';
      form.querySelector<HTMLInputElement>(`[name="type"][value="${values.type}"]`)!.checked = true;
    }
    formatAmountAs(currencyOr(currency.value));
    showTypeChoices();
    if (accountId) account.value = accountId;
    if (categoryId) category.value = categoryId;
    if (account.selectedIndex === -1) account.value = '';
    if (category.selectedIndex === -1) category.value = '';
  };

  const startNew = (prefill?: RecurringTemplatePrefill): void => {
    edited = null;
    fill(prefill ?? null, prefill?.account_id, prefill?.category_id);
    schedule.start(null, prefill && { day: prefill.day_of_month, month: prefill.start_month });
    showSummary(false);
  };

  const startEdit = (template: EditedTemplate): void => {
    edited = template;
    fill(template, template.account.id, template.category.id);
    schedule.start(template);
    showSummary(false);
  };

  const payload = (): Record<string, unknown> => ({
    name: name.value.trim(),
    type: selectedType(),
    amount: plainAmount(),
    currency: currency.value,
    category_id: category.value,
    account_id: account.value,
    description: note.value.trim() || (edited ? null : undefined),
    ...schedule.payload(),
  });

  const save = async (): Promise<void> => {
    showError('');
    schedule.openRefusedPart();
    if (rules.refuse()) return;
    const next = schedule.outlook()?.next ?? null;
    if (schedule.needsConfirmation() && !(await confirmFarPayment(next, signal))) return;

    setSaving(true);
    try {
      const type = selectedType();
      const response = await fetch(edited ? `/api/recurring/${edited.id}` : '/api/recurring', {
        method: edited ? 'PUT' : 'POST',
        headers: getCsrfHeaders({ 'Content-Type': 'application/json', Accept: 'application/json' }),
        body: JSON.stringify(payload()),
      });
      if (!response.ok) throw new Error(await responseError(response));
      const { data } = (await response.json()) as { data: RecurringTemplateOutput };
      drawer.dispatchEvent(new CustomEvent('drawer:close'));
      window.dispatchEvent(new CustomEvent('recurring:templates-updated', { detail: { type } }));
      const planned = data.nextDueDate;
      const upcoming = planned && planned >= getWorkspaceToday() ? planned : next;
      addToast(savedMessage(data.status, upcoming), 'success');
    } catch (error) {
      const message = error instanceof Error ? error.message : SAVE_FAILED;
      showError(message);
      addToast(message, 'error');
    } finally {
      setSaving(false);
    }
  };

  form.addEventListener('change', ({ target }) => {
    if (target instanceof HTMLInputElement && target.name === 'type') showTypeChoices();
    if (target === currency) {
      const value = currencyOr(currency.value);
      formatAmountAs(value);
      amount.value = formatAmountForDisplay(stripAmountFormatting(amount.value, value), value);
    }
    showSummary(true);
  });
  form.addEventListener('input', () => showSummary(true));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void save();
  });

  signal.addEventListener(
    'abort',
    () => {
      clearTimeout(announceTimer);
      amountFormatter?.cleanup();
    },
    { once: true }
  );

  return { startNew, startEdit };
}
