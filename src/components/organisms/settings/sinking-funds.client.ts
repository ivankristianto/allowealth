/** Sinking fund settings: one dialog adds or edits a fund, another confirms a delete. */
import {
  getConfirmationModalElements,
  setConfirmLoading,
  showConfirmError,
} from '@/components/molecules/ConfirmationModal.client';
import { setButtonLoading } from '@/lib/client-utils';
import { isValidCurrency, type Currency } from '@/lib/constants/currency';
import type {
  CreateSinkingFundInput,
  SinkingFund,
  UpdateSinkingFundInput,
} from '@/lib/contracts/fire-analytics';
import {
  clearErrorsWhenFixed,
  clearFieldErrors,
  showFieldErrors,
} from '@/lib/forms/field-errors.client';
import { validateSinkingFund } from '@/lib/fire/form-rules';
import {
  SettingsRequestError,
  reloadCurrentPage,
  sendJson,
} from '@/lib/fire/settings-request.client';
import {
  attachAmountFormatter,
  formatAmountForDisplay,
  stripAmountFormatting,
  type AmountFormatterHandle,
} from '@/lib/formatting/amount-input';
import { onPageReady } from '@/lib/page-lifecycle.client';
import { addToast } from '@/lib/stores/toastStore';

const ENDPOINT = '/api/sinking-funds';

interface FundFields {
  name: string;
  target_amount: string;
  monthly_allocation: string;
  currency: Currency;
  start_month: string;
  linked_category_id: string | null;
  is_active: boolean;
}

/** The request body for a new fund, or for a change to one (which cannot move its currency). */
export function fundPayload(
  fields: FundFields,
  editing: boolean
): CreateSinkingFundInput | UpdateSinkingFundInput {
  const shared = {
    name: fields.name,
    target_amount: fields.target_amount,
    monthly_allocation: fields.monthly_allocation,
    linked_category_id: fields.linked_category_id,
    start_month: fields.start_month,
  };
  return editing
    ? { ...shared, is_active: fields.is_active }
    : { ...shared, currency: fields.currency };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'The change could not be saved. Try again.';
}

function initSinkingFunds(signal: AbortSignal): void {
  const root = document.querySelector<HTMLElement>('[data-sinking-funds]');
  const modal = document.getElementById('sinking-fund-modal') as HTMLDialogElement | null;
  const form = modal?.querySelector<HTMLFormElement>('[data-fund-form]');
  if (!root || !modal || !form) return;

  const field = <T extends HTMLElement>(name: string) => form.elements.namedItem(name) as T | null;
  const currencySelect = field<HTMLSelectElement>('currency');
  const amountInputs = [...form.querySelectorAll<HTMLInputElement>('[data-fund-amount]')];
  const errorBox = form.querySelector<HTMLElement>('[data-fund-error]');
  const saveButton = form.querySelector<HTMLButtonElement>('[data-fund-save]');
  const activeRow = form.querySelector<HTMLElement>('[data-fund-active-row]');
  const currencyHint = form.querySelector<HTMLElement>('[data-fund-currency-hint]');
  const title = modal.querySelector<HTMLElement>(`#${modal.id}-title`);

  const currency = (): Currency =>
    currencySelect && isValidCurrency(currencySelect.value) ? currencySelect.value : 'IDR';
  const formatters: AmountFormatterHandle[] = amountInputs.map((input) =>
    attachAmountFormatter(input, currency())
  );
  currencySelect?.addEventListener('change', () => {
    formatters.forEach((formatter) => formatter.updateCurrency(currency()));
  });
  signal.addEventListener('abort', () => formatters.forEach((formatter) => formatter.cleanup()));

  const showError = (message: string | null): void => {
    if (!errorBox) return;
    errorBox.textContent = message ?? '';
    errorBox.classList.toggle('hidden', message === null);
  };

  const open = (fund: SinkingFund | null): void => {
    form.reset();
    clearFieldErrors(form);
    showError(null);
    const editing = fund !== null;
    if (title) title.textContent = editing ? 'Edit fund' : 'Add fund';
    field<HTMLInputElement>('id')!.value = fund?.id ?? '';
    field<HTMLInputElement>('start_month')!.value =
      fund?.start_month ?? root.dataset.currentMonth ?? '';
    if (currencySelect) {
      if (fund) currencySelect.value = fund.currency;
      currencySelect.disabled = editing;
    }
    formatters.forEach((formatter) => formatter.updateCurrency(currency()));
    if (fund) {
      field<HTMLInputElement>('name')!.value = fund.name;
      field<HTMLInputElement>('target_amount')!.value = formatAmountForDisplay(
        fund.target_amount,
        fund.currency
      );
      field<HTMLInputElement>('monthly_allocation')!.value = formatAmountForDisplay(
        fund.monthly_allocation,
        fund.currency
      );
      field<HTMLSelectElement>('linked_category_id')!.value = fund.linked_category_id ?? '';
      field<HTMLInputElement>('is_active')!.checked = fund.is_active;
    }
    activeRow?.classList.toggle('hidden', !editing);
    activeRow?.classList.toggle('flex', editing);
    currencyHint?.classList.toggle('hidden', !editing);
    modal.showModal();
    field<HTMLInputElement>('name')?.focus();
  };

  root.querySelector('[data-fund-add]')?.addEventListener('click', () => open(null));
  root.querySelectorAll<HTMLButtonElement>('[data-fund-edit]').forEach((button) => {
    button.addEventListener('click', () => {
      open(JSON.parse(button.dataset.fund ?? 'null') as SinkingFund | null);
    });
  });
  form.querySelector('[data-fund-cancel]')?.addEventListener('click', () => modal.close());

  const readFields = (): { id: string; fields: FundFields } => {
    const data = new FormData(form);
    const text = (name: string) => String(data.get(name) ?? '').trim();
    return {
      id: text('id'),
      fields: {
        name: text('name'),
        target_amount: stripAmountFormatting(text('target_amount'), currency()),
        monthly_allocation: stripAmountFormatting(text('monthly_allocation'), currency()),
        currency: currency(),
        start_month: text('start_month'),
        linked_category_id: text('linked_category_id') || null,
        is_active: data.get('is_active') === 'on',
      },
    };
  };
  clearErrorsWhenFixed(form, () => validateSinkingFund(readFields().fields));

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    showError(null);
    const { id, fields } = readFields();
    if (showFieldErrors(form, validateSinkingFund(fields))) return;

    setButtonLoading(saveButton, true);
    try {
      await sendJson(
        id ? `${ENDPOINT}/${encodeURIComponent(id)}` : ENDPOINT,
        id ? 'PUT' : 'POST',
        fundPayload(fields, Boolean(id))
      );
      modal.close();
      addToast(id ? 'Fund saved' : 'Fund added', 'success');
      await reloadCurrentPage();
    } catch (error) {
      const serverFields = error instanceof SettingsRequestError ? error.fields : {};
      if (!showFieldErrors(form, serverFields)) showError(errorMessage(error));
    } finally {
      setButtonLoading(saveButton, false);
    }
  });

  const modalHost = document.querySelector('[data-fund-delete-modal]');
  const confirm = modalHost ? getConfirmationModalElements(modalHost) : null;
  let deleteId: string | null = null;
  root.querySelectorAll<HTMLButtonElement>('[data-fund-delete]').forEach((button) => {
    button.addEventListener('click', () => {
      deleteId = button.dataset.id ?? null;
      const heading = modalHost?.querySelector('[data-modal-title]');
      if (heading) heading.textContent = `Delete ${button.dataset.name}?`;
      confirm?.errorElement?.classList.add('hidden');
      confirm?.modal?.showModal();
    });
  });
  confirm?.cancelButton?.addEventListener('click', () => confirm.modal?.close());
  confirm?.confirmButton?.addEventListener('click', async () => {
    if (!deleteId) return;
    setConfirmLoading(confirm.confirmButton, true);
    try {
      await sendJson(`${ENDPOINT}/${encodeURIComponent(deleteId)}`, 'DELETE');
      confirm.modal?.close();
      addToast('Fund deleted', 'success');
      await reloadCurrentPage();
    } catch (error) {
      showConfirmError(confirm.errorElement, errorMessage(error));
    } finally {
      setConfirmLoading(confirm.confirmButton, false);
    }
  });
}

onPageReady(initSinkingFunds);
