import {
  CURRENCY_META,
  DEFAULT_CURRENCY,
  isValidCurrency,
  type Currency,
} from '@/lib/constants/currency';
import { fillFromChoices } from '@/lib/accounts/account-choices.client';
import { csrfFetch } from '@/lib/csrf-client';
import { attachAmountFormatter, stripAmountFormatting } from '@/lib/formatting/amount-input';
import { addToast } from '@/lib/stores/toastStore';

export interface TransferPrefill {
  fromAccountId?: string;
  toAccountId?: string;
}

interface TransferFields {
  from: HTMLSelectElement;
  to: HTMLSelectElement;
  amount: HTMLInputElement;
  currencyBadge: HTMLElement | null;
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
    currencyBadge: form.querySelector('[data-transfer-currency]'),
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

export function syncTransferTargets(form: HTMLFormElement): Currency | null {
  const fields = fieldsOf(form);
  if (!fields) return null;
  const currency = currencyOf(selectedOption(fields.from));
  for (const option of Array.from(fields.to.options)) {
    if (!option.value) continue;
    const usable = option.value !== fields.from.value && currencyOf(option) === currency;
    option.hidden = !usable;
    option.disabled = !usable;
  }
  if (selectedOption(fields.to)?.disabled) fields.to.value = '';
  return currency;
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
  if (toOption) {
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
  signal.addEventListener('abort', () => formatter.cleanup());

  const showError = (message: string | null) => {
    if (!fields.error) return;
    fields.error.textContent = message ?? '';
    fields.error.classList.toggle('hidden', !message);
  };

  const sync = () => {
    const currency = syncTransferTargets(form) ?? DEFAULT_CURRENCY;
    formatter.updateCurrency(currency);
    if (fields.currencyBadge) {
      fields.currencyBadge.textContent = `${CURRENCY_META[currency].symbol} ${currency}`;
    }
  };
  const chooseLiquidSource = () => {
    const liquid = Array.from(fields.from.options).find(
      (option) => option.dataset.liquid === 'true'
    );
    if (liquid) fields.from.value = liquid.value;
  };
  form.addEventListener('change', sync, { signal });
  chooseLiquidSource();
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

  form.addEventListener(
    'submit',
    async (event) => {
      event.preventDefault();
      showError(null);
      const currency = currencyOf(selectedOption(fields.from));
      const amount = stripAmountFormatting(fields.amount.value, currency);
      if (!fields.from.value) return showError('Choose the account to transfer from.');
      if (!fields.to.value) return showError('Choose the account to transfer to.');
      if (!(Number(amount) > 0)) return showError('Enter an amount above zero.');
      const notes = new FormData(form).get('notes')?.toString().trim() || undefined;

      if (fields.submit) fields.submit.disabled = true;
      try {
        const response = await csrfFetch('/api/accounts/transfer', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fromAccountId: fields.from.value,
            toAccountId: fields.to.value,
            amount,
            notes,
          }),
        });
        const result = await response.json().catch(() => null);
        if (!response.ok || !result?.success) {
          throw new Error(result?.error?.message || 'Transfer failed');
        }
        addToast('Transfer saved', 'success');
        form.reset();
        chooseLiquidSource();
        sync();
        onDone();
      } catch (error) {
        showError(error instanceof Error ? error.message : 'Transfer failed');
      } finally {
        if (fields.submit) fields.submit.disabled = false;
      }
    },
    { signal }
  );
}
