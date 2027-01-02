import {
  CURRENCY_META,
  DEFAULT_CURRENCY,
  isValidCurrency,
  type Currency,
} from '@/lib/constants/currency';
import { fillFromChoices } from '@/lib/accounts/account-choices.client';
import type { AnsweredForm } from '@/lib/accounts/entry-balances.client';
import { csrfFetch } from '@/lib/csrf-client';
import { exchangeRateLines } from '@/lib/finance/exchange';
import {
  attachAmountFormatter,
  formatAmountForDisplay,
  stripAmountFormatting,
} from '@/lib/formatting/amount-input';
import { addToast } from '@/lib/stores/toastStore';
import {
  LATE_NETWORK_ERROR,
  NETWORK_ERROR,
  entryIdOf,
  forgetEntryId,
  readRefusal,
  showEntryError,
} from '@/lib/transactions/retry-safe-entry.client';
import type { TransferFormData } from '@/lib/types/transaction';

export interface TransferPrefill {
  fromAccountId?: string;
  toAccountId?: string;
}

interface TransferFields {
  from: HTMLSelectElement;
  to: HTMLSelectElement;
  amount: HTMLInputElement;
  amountLabel: HTMLElement | null;
  currencyBadge: HTMLElement | null;
  received: HTMLElement | null;
  toAmount: HTMLInputElement | null;
  toCurrencyBadge: HTMLElement | null;
  rate: HTMLElement | null;
  notes: HTMLInputElement | null;
  dateField: HTMLElement | null;
  date: HTMLInputElement | null;
  error: HTMLElement | null;
  submit: HTMLButtonElement | null;
}

function fieldsOf(form: HTMLFormElement): TransferFields | null {
  const from = form.querySelector<HTMLSelectElement>('[data-transfer-from-select]');
  const to = form.querySelector<HTMLSelectElement>('[data-transfer-to-select]');
  const amount = form.querySelector<HTMLInputElement>('input[name="amount"]');
  if (!from || !to || !amount) return null;
  return {
    from,
    to,
    amount,
    amountLabel: form.querySelector('[data-transfer-amount-label]'),
    currencyBadge: form.querySelector('[data-transfer-currency]'),
    received: form.querySelector('[data-transfer-received]'),
    toAmount: form.querySelector('input[name="toAmount"]'),
    toCurrencyBadge: form.querySelector('[data-transfer-to-currency]'),
    rate: form.querySelector('[data-transfer-rate]'),
    notes: form.querySelector('input[name="notes"]'),
    dateField: form.querySelector('[data-transfer-date]'),
    date: form.querySelector('input[name="transactionDate"]'),
    error: form.querySelector('[data-transfer-error]'),
    submit: form.querySelector('button[type="submit"]'),
  };
}

function selectedOption(select: HTMLSelectElement): HTMLOptionElement | undefined {
  return select.options[select.selectedIndex];
}

function currencyOf(option: HTMLOptionElement | undefined): Currency {
  const value = option?.dataset.currency;
  return value && isValidCurrency(value) ? value : DEFAULT_CURRENCY;
}

export interface TransferCurrencies {
  from: Currency;
  to: Currency | null;
  isExchange: boolean;
}

export function transferCurrencies(form: HTMLFormElement): TransferCurrencies | null {
  const fields = fieldsOf(form);
  if (!fields) return null;
  const from = currencyOf(selectedOption(fields.from));
  const to = fields.to.value ? currencyOf(selectedOption(fields.to)) : null;
  return { from, to, isExchange: to !== null && to !== from };
}

export function syncTransferTargets(form: HTMLFormElement): Currency | null {
  const fields = fieldsOf(form);
  if (!fields) return null;
  for (const option of Array.from(fields.to.options)) {
    if (!option.value) continue;
    const usable = option.value !== fields.from.value;
    option.hidden = !usable;
    option.disabled = !usable;
  }
  if (selectedOption(fields.to)?.disabled) fields.to.value = '';
  return currencyOf(selectedOption(fields.from));
}

export function exchangeRateText(form: HTMLFormElement): string[] {
  const fields = fieldsOf(form);
  const currencies = transferCurrencies(form);
  if (!fields?.toAmount || !currencies?.isExchange || !currencies.to) return [];
  const sent = Number(stripAmountFormatting(fields.amount.value, currencies.from));
  const received = Number(stripAmountFormatting(fields.toAmount.value, currencies.to));
  return exchangeRateLines(sent, received, currencies.from, currencies.to) ?? [];
}

export function reloadTransferChoices(form: HTMLFormElement): void {
  const fields = fieldsOf(form);
  if (!fields) return;
  fillFromChoices(fields.from, false);
  fillFromChoices(fields.to, true);
  syncTransferTargets(form);
  form.dispatchEvent(new Event('change'));
}

export function prefillTransfer(form: HTMLFormElement, prefill: TransferPrefill): void {
  const fields = fieldsOf(form);
  if (!fields) return;
  const optionIn = (select: HTMLSelectElement, id: string | undefined) =>
    id ? Array.from(select.options).find((option) => option.value === id) : undefined;

  const fromOption = optionIn(fields.from, prefill.fromAccountId);
  if (fromOption) fields.from.value = fromOption.value;
  else if (prefill.fromAccountId) fields.from.selectedIndex = -1;

  const toOption = optionIn(fields.to, prefill.toAccountId);
  if (toOption && !prefill.fromAccountId) {
    const currency = currencyOf(toOption);
    const fits = (option: HTMLOptionElement | undefined) =>
      option !== undefined && option.value !== toOption.value && currencyOf(option) === currency;
    if (!fits(selectedOption(fields.from))) {
      const sources = Array.from(fields.from.options).filter(fits);
      const source = sources.find((option) => option.dataset.liquid === 'true') ?? sources[0];
      if (source) fields.from.value = source.value;
    }
  }
  syncTransferTargets(form);
  if (toOption && !toOption.disabled) fields.to.value = toOption.value;
  else if (prefill.toAccountId) fields.to.value = '';
  form.dispatchEvent(new Event('change'));
}

function showTransferError(fields: TransferFields, message: string | null): void {
  if (!fields.error) return;
  fields.error.textContent = message ?? '';
  fields.error.classList.toggle('hidden', !message);
}

export function editTransfer(form: HTMLFormElement, transfer: TransferFormData): void {
  const fields = fieldsOf(form);
  if (!fields) return;
  forgetEntryId(form);
  form.dataset.mode = 'edit';
  form.dataset.transactionId = transfer.id;
  prefillTransfer(form, {
    fromAccountId: transfer.account_id,
    toAccountId: transfer.to_account_id,
  });
  const from = isValidCurrency(transfer.currency) ? transfer.currency : DEFAULT_CURRENCY;
  fields.amount.value = formatAmountForDisplay(transfer.amount, from);
  if (fields.toAmount) {
    const to =
      transfer.to_currency && isValidCurrency(transfer.to_currency) ? transfer.to_currency : from;
    fields.toAmount.value = transfer.to_amount
      ? formatAmountForDisplay(transfer.to_amount, to)
      : '';
  }
  if (fields.notes) fields.notes.value = transfer.title;
  if (fields.date) fields.date.value = transfer.transaction_date;
  fields.dateField?.classList.remove('hidden');
  if (fields.submit) fields.submit.textContent = 'Save Changes';
  form.dispatchEvent(new Event('change'));

  const missing = [
    fields.from.value === transfer.account_id ? '' : transfer.account_name,
    fields.to.value === transfer.to_account_id ? '' : transfer.to_account_name,
  ].find(Boolean);
  showTransferError(
    fields,
    missing
      ? `"${missing}" is not in the account list. If it is deactivated, reopen it from Closed accounts first.`
      : null
  );
}

function chooseLiquidSource(fields: TransferFields): void {
  const liquid = Array.from(fields.from.options).find((option) => option.dataset.liquid === 'true');
  if (liquid) fields.from.value = liquid.value;
}

export function resetTransferForm(form: HTMLFormElement): void {
  const fields = fieldsOf(form);
  if (!fields) return;
  forgetEntryId(form);
  form.dataset.mode = 'create';
  form.dataset.transactionId = '';
  form.reset();
  chooseLiquidSource(fields);
  fields.dateField?.classList.add('hidden');
  showTransferError(fields, null);
  if (fields.submit) {
    fields.submit.textContent = 'Transfer';
    fields.submit.disabled = false;
  }
  form.dispatchEvent(new Event('form:reset-state-changed'));
  form.dispatchEvent(new Event('change'));
}

export function initTransferForm(
  form: HTMLFormElement,
  signal: AbortSignal,
  onDone: () => void
): void {
  const fields = fieldsOf(form);
  if (!fields) return;
  fillFromChoices(fields.from, false);
  fillFromChoices(fields.to, true);
  const formatter = attachAmountFormatter(fields.amount, DEFAULT_CURRENCY);
  const toFormatter = fields.toAmount
    ? attachAmountFormatter(fields.toAmount, DEFAULT_CURRENCY)
    : null;
  signal.addEventListener('abort', () => {
    formatter.cleanup();
    toFormatter?.cleanup();
  });

  const showError = (message: string | null) => showTransferError(fields, message);

  const showRate = () => {
    if (!fields.rate) return;
    fields.rate.replaceChildren(
      ...exchangeRateText(form).map((line) => {
        const span = document.createElement('span');
        span.textContent = line;
        return span;
      })
    );
  };

  const sync = () => {
    const currency = syncTransferTargets(form) ?? DEFAULT_CURRENCY;
    const currencies = transferCurrencies(form);
    const exchange = currencies?.isExchange === true && currencies.to !== null;
    formatter.updateCurrency(currency);
    if (fields.currencyBadge) {
      fields.currencyBadge.textContent = `${CURRENCY_META[currency].symbol} ${currency}`;
    }
    if (fields.amountLabel) fields.amountLabel.textContent = exchange ? 'Amount sent' : 'Amount';
    fields.received?.classList.toggle('hidden', !exchange);
    if (exchange && currencies.to) {
      toFormatter?.updateCurrency(currencies.to);
      if (fields.toCurrencyBadge) {
        fields.toCurrencyBadge.textContent = `${CURRENCY_META[currencies.to].symbol} ${currencies.to}`;
      }
    }
    showRate();
  };
  form.addEventListener('change', sync, { signal });
  form.addEventListener('input', showRate, { signal });
  chooseLiquidSource(fields);
  sync();

  form.querySelector('[data-transfer-swap]')?.addEventListener(
    'click',
    () => {
      const previousTo = fields.to.value;
      if (!previousTo) return;
      const previousFrom = fields.from.value;
      fields.from.value = previousTo;
      sync();
      fields.to.value = previousFrom;
      sync();
    },
    { signal }
  );

  let activeSubmission: symbol | null = null;
  form.addEventListener('form:reset-state-changed', () => (activeSubmission = null), { signal });
  const announceUnconfirmed = () => form.dispatchEvent(new CustomEvent('transaction-unconfirmed'));

  form.addEventListener(
    'submit',
    async (event) => {
      event.preventDefault();
      showError(null);
      const currencies = transferCurrencies(form);
      const currency = currencies?.from ?? DEFAULT_CURRENCY;
      const amount = stripAmountFormatting(fields.amount.value, currency);
      if (!fields.from.value) return showError('Choose the account to transfer from.');
      if (!fields.to.value) return showError('Choose the account to transfer to.');
      if (!(Number(amount) > 0)) return showError('Enter an amount above zero.');
      let toAmount: string | undefined;
      if (currencies?.isExchange && currencies.to) {
        toAmount = stripAmountFormatting(fields.toAmount?.value ?? '', currencies.to);
        if (!(Number(toAmount) > 0)) {
          return showError(`Enter the amount received in ${currencies.to}.`);
        }
      }
      const notes = new FormData(form).get('notes')?.toString().trim() || undefined;
      const editingId = form.dataset.mode === 'edit' ? form.dataset.transactionId : '';
      const transactionDate = editingId ? fields.date?.value : undefined;
      if (editingId && !transactionDate) return showError('Choose the date of this transfer.');
      if (fields.submit?.disabled) return;

      const submission = Symbol('submission');
      activeSubmission = submission;
      const formWasReset = () => activeSubmission !== submission;
      const reportAfterReset = (message: string, type: 'success' | 'error') => {
        addToast(message, type);
        announceUnconfirmed();
      };

      if (fields.submit) fields.submit.disabled = true;
      try {
        const response = await csrfFetch(
          editingId ? `/api/accounts/transfer/${editingId}` : '/api/accounts/transfer',
          {
            method: editingId ? 'PUT' : 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(!editingId && { 'Idempotency-Key': entryIdOf(form) }),
            },
            body: JSON.stringify({
              fromAccountId: fields.from.value,
              toAccountId: fields.to.value,
              amount,
              toAmount,
              notes: editingId ? (notes ?? '') : notes,
              transactionDate,
              alreadyIncludedIn: (form as AnsweredForm).includedIn,
            }),
          }
        );
        const result = await response.json();
        if (!response.ok || !result.success) {
          if (formWasReset()) {
            reportAfterReset(result.error?.message || 'Transfer failed', 'error');
            return;
          }
          showEntryError(form, fields.error, readRefusal(form, result.error, 'Transfer failed'));
          return;
        }
        const kind = toAmount ? 'Exchange' : 'Transfer';
        const successMessage = editingId ? `${kind} updated` : 'Transfer saved';
        if (formWasReset()) {
          reportAfterReset(successMessage, 'success');
          return;
        }
        addToast(successMessage, 'success');
        resetTransferForm(form);
        onDone();
      } catch {
        if (formWasReset()) {
          reportAfterReset(LATE_NETWORK_ERROR, 'error');
          return;
        }
        showEntryError(form, fields.error, { message: NETWORK_ERROR });
        announceUnconfirmed();
      } finally {
        if (!formWasReset()) {
          activeSubmission = null;
          if (fields.submit) fields.submit.disabled = false;
        }
      }
    },
    { signal }
  );
}
