import type { Currency } from '@/lib/constants/currency';
import { refreshFieldErrors, showFieldErrors } from '@/lib/forms/field-errors.client';
import { stripAmountFormatting, storedAmountInput } from '@/lib/formatting/amount-input';
import { plainRate, rateError, rateInput, showRateError } from '@/lib/formatting/rate-input';
import { send, showError, termsCurrency, whileSaving } from './ScheduleForm.client';
import { attachPriceFields, type PriceFields } from './SchedulePriceFields.client';

const TERM_FIELDS = [
  'instrument_group',
  'frequency',
  'principal',
  'coupon_rate_pct',
  'purchase_date',
  'maturity_date',
  'first_payment_date',
  'disposed_on',
  'purchase_price',
  'payout_account_id',
] as const;
const AMOUNT_TERMS = ['principal', 'purchase_price'] as const;

interface TermsNumbers {
  showStoredIn: (currency: Currency) => void;
  retypeIn: (currency: Currency) => void;
}

interface TermNumbers {
  principal: string;
  coupon_rate_pct: string | null;
  purchase_price: string | null;
}

export function termNumbersToSend(
  read: (name: string) => string,
  currency: Currency
): TermNumbers | { rateProblem: string } {
  const rate = plainRate(read('coupon_rate_pct'));
  const rateProblem = rate === '' ? null : rateError(rate, currency);
  if (rateProblem) return { rateProblem };
  return {
    principal: stripAmountFormatting(read('principal'), currency),
    coupon_rate_pct: rate || null,
    purchase_price: stripAmountFormatting(read('purchase_price'), currency) || null,
  };
}

export function attachTermsNumbers(form: HTMLFormElement): TermsNumbers {
  const input = (name: string) => {
    const control = form.elements.namedItem(name);
    return control instanceof HTMLInputElement ? control : null;
  };
  const amounts = AMOUNT_TERMS.map(input)
    .filter((field) => field !== null)
    .map((field) => storedAmountInput(field, 'IDR'));
  const rate = input('coupon_rate_pct');
  return {
    showStoredIn: (currency) => {
      amounts.forEach((amount) => amount.showStored(amount.input.value, currency));
      if (rate) rateInput(rate, currency);
    },
    retypeIn: (currency) => {
      amounts.forEach((amount) => amount.retype(currency));
      if (rate) rateInput(rate, currency);
    },
  };
}

function clearFieldErrors(form: HTMLFormElement): void {
  form
    .querySelectorAll('[aria-invalid="true"]')
    .forEach((field) => field.setAttribute('aria-invalid', 'false'));
  form
    .querySelectorAll<HTMLInputElement>('[data-rate-input]')
    .forEach((field) => showRateError(field, null));
}

export interface TermsForm {
  open: (trigger: HTMLElement, termsJson: string | undefined, focusOn?: string) => void;
}

export function attachTermsForm(
  dialog: HTMLDialogElement,
  onSaved: () => Promise<void> | void,
  signal: AbortSignal
): TermsForm | null {
  const form = dialog.querySelector<HTMLFormElement>('[data-terms-form]');
  if (!form) return null;
  const numbers = attachTermsNumbers(form);
  const price = attachPriceFields(form);
  const markChosen = (event: Event) => {
    const field = event.target;
    if (!(field instanceof HTMLSelectElement) || field.name !== 'payout_account_id') return;
    if (event instanceof KeyboardEvent && ['Tab', 'Shift', 'Escape'].includes(event.key)) return;
    field.dataset.chosen = '';
  };
  for (const type of ['change', 'pointerdown', 'keydown']) {
    form.addEventListener(type, markChosen, { signal });
  }
  const rateSlot = form.querySelector<HTMLElement>('[data-field-error="coupon_rate_pct"]');
  form.addEventListener(
    'input',
    () =>
      refreshFieldErrors(form, {
        ...price?.errors(),
        coupon_rate_pct: rateSlot?.textContent ?? '',
      }),
    { signal }
  );
  form.addEventListener(
    'submit',
    (event) => {
      event.preventDefault();
      void whileSaving(form, async () => {
        if (await saveTerms(form, price)) await onSaved();
      });
    },
    { signal }
  );
  return {
    open: (trigger, termsJson, focusOn) => {
      openTerms(dialog, trigger, termsJson, numbers, price);
      const field = focusOn ? form.elements.namedItem(focusOn) : null;
      if (field instanceof HTMLElement) field.focus();
    },
  };
}

function openTerms(
  dialog: HTMLDialogElement,
  trigger: HTMLElement,
  raw: string | undefined,
  numbers: TermsNumbers,
  price: PriceFields | null
): void {
  const form = dialog.querySelector<HTMLFormElement>('[data-terms-form]');
  const title = dialog.querySelector<HTMLElement>('[data-terms-title]');
  const accountField = dialog.querySelector<HTMLElement>('[data-terms-account-field]');
  if (!form || !title || !accountField) return;

  const terms = raw ? (JSON.parse(raw) as Record<string, string>) : null;
  form.reset();
  form.dataset.accountId = terms?.account_id ?? '';
  form.dataset.currency = terms?.currency ?? '';
  accountField.hidden = terms !== null;
  title.textContent =
    terms?.heading ?? (terms ? `Schedule of ${terms.name}` : 'Add a holding schedule');
  showHoldingPayouts(form, [terms?.payout_account_id ?? '', terms?.payout_suggestion ?? '']);
  if (terms) {
    for (const field of TERM_FIELDS) {
      if (terms[field] === undefined) continue;
      const control = form.elements.namedItem(field);
      if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) {
        control.value = terms[field];
      }
    }
  }
  const accountSelect = form.elements.namedItem('account_id');
  const currencyOf = () =>
    terms?.currency ??
    (accountSelect instanceof HTMLSelectElement
      ? (accountSelect.selectedOptions[0]?.textContent?.match(/\((\w{3})\)\s*$/)?.[1] ?? '')
      : '');
  limitPayoutAccounts(form, currencyOf());
  numbers.showStoredIn(termsCurrency(currencyOf()));
  price?.opened(termsCurrency(currencyOf()), Boolean(terms?.money_moved_since));
  if (!terms && accountSelect instanceof HTMLSelectElement) {
    accountSelect.onchange = () => {
      limitPayoutAccounts(form, currencyOf());
      numbers.retypeIn(termsCurrency(currencyOf()));
      price?.currencyChanged(termsCurrency(currencyOf()));
    };
  }
  const payout = form.elements.namedItem('payout_account_id');
  const suggested = form.querySelector<HTMLElement>('[data-payout-suggested]');
  const suggestion = terms?.payout_suggestion ?? '';
  const prefill = payout instanceof HTMLSelectElement && payout.value === '' && suggestion !== '';
  if (prefill) payout.value = suggestion;
  const prefilled = prefill && payout.value === suggestion;
  if (suggested) suggested.hidden = !prefilled;
  if (payout instanceof HTMLSelectElement) {
    payout.dataset.suggested = prefilled ? suggestion : '';
    delete payout.dataset.chosen;
  }
  dialog.querySelector('[data-terms-error]')?.classList.add('hidden');
  clearFieldErrors(form);
  trigger.focus();
  dialog.showModal();
}

function showHoldingPayouts(form: HTMLFormElement, ids: string[]): void {
  const payout = form.elements.namedItem('payout_account_id');
  const top = form.querySelector<HTMLOptGroupElement>('[data-payout-top]');
  if (!(payout instanceof HTMLSelectElement) || !top) return;
  top.replaceChildren();
  for (const id of new Set(ids.filter(Boolean))) {
    const source = Array.from(payout.options).find(
      (option) => option.value === id && option.parentElement !== top
    );
    if (source) top.append(source.cloneNode(true));
  }
  top.hidden = top.children.length === 0;
}

export function payoutToSend(
  value: string,
  suggested: string,
  chosen: boolean
): string | null | undefined {
  if (!chosen && suggested !== '' && value === suggested) return undefined;
  return value === '' ? null : value;
}

export function payoutOptionShown(
  option: { currency: string; closed: boolean; inTopGroup: boolean },
  holdingCurrency: string
): boolean {
  if (option.currency !== '' && option.currency !== holdingCurrency) return false;
  return !option.closed || option.inTopGroup;
}

function limitPayoutAccounts(form: HTMLFormElement, currency: string): void {
  const payout = form.elements.namedItem('payout_account_id');
  const top = form.querySelector<HTMLOptGroupElement>('[data-payout-top]');
  if (!(payout instanceof HTMLSelectElement)) return;
  for (const option of Array.from(payout.options)) {
    const shown = payoutOptionShown(
      {
        currency: option.dataset.currency ?? '',
        closed: 'payoutClosed' in option.dataset,
        inTopGroup: option.parentElement === top,
      },
      currency
    );
    option.disabled = !shown;
    option.hidden = !shown;
  }
  for (const group of Array.from(payout.querySelectorAll<HTMLOptGroupElement>('optgroup'))) {
    if (group !== top) group.hidden = !group.querySelector('option:not([hidden])');
  }
  if (payout.selectedOptions[0]?.disabled) payout.value = '';
}

export async function saveTerms(
  form: HTMLFormElement,
  price: PriceFields | null = null
): Promise<boolean> {
  const data = new FormData(form);
  const accountSelect = form.elements.namedItem('account_id');
  const accountId =
    form.dataset.accountId ||
    (accountSelect instanceof HTMLSelectElement ? accountSelect.value : '');
  if (!accountId) {
    showError(
      form.querySelector('[data-terms-error]'),
      'Choose an account.',
      accountSelect instanceof HTMLElement ? accountSelect : null
    );
    return false;
  }
  const currency = termsCurrency(
    form.dataset.currency ||
      (accountSelect instanceof HTMLSelectElement
        ? (accountSelect.selectedOptions[0]?.textContent?.match(/\((\w{3})\)\s*$/)?.[1] ?? '')
        : '')
  );
  const text = (name: string) => String(data.get(name) ?? '').trim();
  const payoutField = form.elements.namedItem('payout_account_id');
  const payoutSelect = payoutField instanceof HTMLSelectElement ? payoutField : null;
  const optional = (name: string) => text(name) || null;
  clearFieldErrors(form);
  form.querySelector('[data-terms-error]')?.classList.add('hidden');
  if (showFieldErrors(form, price?.refusesSave() ?? {})) return false;
  const numbers = termNumbersToSend(text, currency);
  if ('rateProblem' in numbers) {
    const rateField = form.elements.namedItem('coupon_rate_pct');
    if (rateField instanceof HTMLInputElement) {
      showRateError(rateField, numbers.rateProblem);
      rateField.focus();
    }
    return false;
  }

  if (!text('purchase_date')) {
    const bought = form.elements.namedItem('purchase_date');
    showError(
      form.querySelector('[data-terms-error]'),
      'Choose the day you bought it.',
      bought instanceof HTMLElement ? bought : null
    );
    return false;
  }

  const failure = await send(
    `/api/accounts/${accountId}/schedule`,
    'PUT',
    {
      instrument_group: text('instrument_group'),
      frequency: text('frequency'),
      principal: numbers.principal,
      coupon_rate_pct: numbers.coupon_rate_pct,
      purchase_date: text('purchase_date'),
      maturity_date: optional('maturity_date'),
      first_payment_date: optional('first_payment_date'),
      disposed_on: optional('disposed_on'),
      purchase_price: numbers.purchase_price,
      payout_account_id: payoutSelect
        ? payoutToSend(
            payoutSelect.value,
            payoutSelect.dataset.suggested ?? '',
            'chosen' in payoutSelect.dataset
          )
        : undefined,
    },
    'The schedule could not be saved.'
  );
  if (failure) {
    showError(form.querySelector('[data-terms-error]'), failure);
    return false;
  }
  return true;
}
