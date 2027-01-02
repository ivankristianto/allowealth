/**
 * The record payment form, shared by the schedule's cell dialog and Recurring's queue and calendar.
 * The server computes every figure; this only reads the form and posts it.
 */
import { csrfFetch } from '@/lib/csrf-client';
import { isValidCurrency, type Currency } from '@/lib/constants/currency';
import type { OpenPayment } from '@/lib/contracts/schedule';
import { stripAmountFormatting, storedAmountInput } from '@/lib/formatting/amount-input';
import { whileWorking } from './ScheduleForm.client';

interface ApiError {
  error?: { message?: string; details?: Array<{ message?: string }> };
}

const REQUIRED: ReadonlyArray<[name: string, message: string]> = [
  ['amount', 'Type the amount that arrived.'],
  ['date', 'Pick the date the money arrived.'],
  ['landing_account_id', 'Choose the account the money landed in.'],
  ['category_id', 'Choose a passive income category.'],
];

function control(form: HTMLFormElement, name: string): HTMLInputElement | HTMLSelectElement | null {
  return form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | null;
}

export function showPaymentError(form: HTMLFormElement, message: string, field?: string): void {
  const target = form.querySelector<HTMLElement>('[data-payment-error]');
  if (!target) return;
  target.textContent = message;
  target.classList.remove('hidden');
  const input = field ? control(form, field) : null;
  if (input) {
    input.setAttribute('aria-invalid', 'true');
    input.focus();
  }
}

export function clearPaymentError(form: HTMLFormElement): void {
  form.querySelector('[data-payment-error]')?.classList.add('hidden');
  form
    .querySelectorAll('[aria-invalid]')
    .forEach((element) => element.removeAttribute('aria-invalid'));
}

/** Prefills the form from a row; accounts in another currency are disabled and hidden. */
export function fillPaymentForm(form: HTMLFormElement, payment: OpenPayment): void {
  clearPaymentError(form);
  const set = (name: string, value: string) => {
    const input = control(form, name);
    if (input) input.value = value;
  };
  set('account_id', payment.account_id);
  set('month', payment.month);
  set('currency', payment.currency);
  const amount = control(form, 'amount');
  if (amount instanceof HTMLInputElement) {
    storedAmountInput(amount, payment.currency).showStored(payment.amount, payment.currency);
  }
  set('date', payment.default_date);
  const accounts = control(form, 'landing_account_id') as HTMLSelectElement | null;
  accounts?.querySelectorAll<HTMLOptionElement>('option[data-currency]').forEach((option) => {
    const other = option.dataset.currency !== payment.currency;
    option.disabled = other;
    option.hidden = other;
  });
  // A group with every account in another currency would show an empty heading
  accounts?.querySelectorAll<HTMLOptGroupElement>('optgroup').forEach((group) => {
    group.hidden = !group.querySelector('option:not([hidden])');
  });
  set('landing_account_id', payment.landing_account?.id ?? '');
  set('category_id', payment.category?.id ?? '');
  const currency = form.querySelector('[data-payment-currency]');
  if (currency) currency.textContent = `(${payment.currency})`;
}

function paymentCurrency(code: string): Currency {
  return isValidCurrency(code) ? code : 'IDR';
}

/** Posts the form. True when the payment was recorded; otherwise the form shows why. */
export async function submitPayment(form: HTMLFormElement): Promise<boolean> {
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (button?.disabled) return false;
  clearPaymentError(form);
  for (const [name, message] of REQUIRED) {
    if (!control(form, name)?.value.trim()) {
      showPaymentError(form, message, name);
      return false;
    }
  }
  let isRecorded = false;
  await whileWorking(button, async () => {
    isRecorded = await postPayment(form);
  });
  return isRecorded;
}

async function postPayment(form: HTMLFormElement): Promise<boolean> {
  const value = (name: string) => control(form, name)?.value.trim() ?? '';
  try {
    const response = await csrfFetch('/api/schedule/payments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        account_id: value('account_id'),
        month: value('month'),
        amount: stripAmountFormatting(value('amount'), paymentCurrency(value('currency'))),
        date: value('date'),
        landing_account_id: value('landing_account_id'),
        category_id: value('category_id'),
      }),
    });
    if (response.ok) return true;
    const body = (await response.json().catch(() => null)) as ApiError | null;
    showPaymentError(
      form,
      body?.error?.details?.[0]?.message ??
        body?.error?.message ??
        'The payment could not be recorded.'
    );
    return false;
  } catch {
    showPaymentError(
      form,
      'The payment could not be recorded. Check the connection and try again.'
    );
    return false;
  }
}
