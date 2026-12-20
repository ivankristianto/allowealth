/** Exchange rate settings: save one month, delete one, and preview then import pasted CSV rows. */
import {
  getConfirmationModalElements,
  setConfirmLoading,
  showConfirmError,
} from '@/components/molecules/ConfirmationModal.client';
import { setButtonLoading } from '@/lib/client-utils';
import { isValidCurrency, type Currency } from '@/lib/constants/currency';
import type { ExchangeRateInput } from '@/lib/contracts/fire-analytics';
import { clearErrorsWhenFixed, showFieldErrors } from '@/lib/fire/field-errors.client';
import { validateFxRate } from '@/lib/fire/form-rules';
import { formatRateString } from '@/lib/fire/format';
import { FX_CSV_RATE_PATTERN, parseFxCsv, type FxCsvResult } from '@/lib/fire/fx-csv';
import {
  SettingsRequestError,
  reloadCurrentPage,
  sendJson,
} from '@/lib/fire/settings-request.client';
import { formatPeriodLabel, shortPeriodLabel } from '@/lib/utils/date';
import { onPageReady } from '@/lib/page-lifecycle.client';
import { addToast } from '@/lib/stores/toastStore';

const ENDPOINT = '/api/exchange-rates';

function showError(box: HTMLElement | null, message: string | null): void {
  if (!box) return;
  box.textContent = message ?? '';
  box.classList.toggle('hidden', message === null);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'The change could not be saved. Try again.';
}

function initExchangeRates(): void {
  const root = document.querySelector<HTMLElement>('[data-exchange-rates]');
  const { base, quote } = root?.dataset ?? {};
  if (!root || !base || !quote || !isValidCurrency(base) || !isValidCurrency(quote)) return;

  const stored = JSON.parse(root.dataset.storedRates ?? '{}') as Record<string, string>;
  const toInput = (row: { month: string; rate: string }): ExchangeRateInput => ({
    base_currency: base as Currency,
    quote_currency: quote as Currency,
    ...row,
  });

  // One month
  const form = root.querySelector<HTMLFormElement>('[data-fx-form]');
  const monthInput = root.querySelector<HTMLInputElement>('[data-fx-month]');
  const rateInput = root.querySelector<HTMLInputElement>('[data-fx-rate]');
  const echo = root.querySelector<HTMLElement>('[data-fx-rate-echo]');
  const formError = root.querySelector<HTMLElement>('[data-fx-form-error]');
  const saveButton = root.querySelector<HTMLButtonElement>('[data-fx-save]');
  const echoDefault = echo?.textContent ?? '';

  const updateEcho = (): void => {
    if (!echo || !rateInput) return;
    const value = rateInput.value.trim();
    // Shows how the digits were read: "16.250" is sixteen and a quarter, not sixteen thousand
    echo.textContent = FX_CSV_RATE_PATTERN.test(value)
      ? `1 ${base} = ${formatRateString(value, quote)} ${quote}`
      : echoDefault;
  };
  rateInput?.addEventListener('input', updateEcho);
  if (form && monthInput && rateInput) {
    clearErrorsWhenFixed(form, () =>
      validateFxRate({ month: monthInput.value, rate: rateInput.value.trim() })
    );
  }

  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    showError(formError, null);
    if (!monthInput || !rateInput) return;
    const rate = rateInput.value.trim();
    if (showFieldErrors(form, validateFxRate({ month: monthInput.value, rate }))) return;

    setButtonLoading(saveButton, true);
    try {
      await sendJson(ENDPOINT, 'POST', { rates: [toInput({ month: monthInput.value, rate })] });
      addToast(`Rate saved for ${formatPeriodLabel(monthInput.value)}`, 'success');
      await reloadCurrentPage();
    } catch (error) {
      const fields = error instanceof SettingsRequestError ? error.fields : {};
      if (!showFieldErrors(form, fields)) showError(formError, errorMessage(error));
      setButtonLoading(saveButton, false);
    }
  });

  root.querySelectorAll<HTMLButtonElement>('[data-fx-edit]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!monthInput || !rateInput) return;
      monthInput.value = button.dataset.month ?? '';
      rateInput.value = button.dataset.rate ?? '';
      updateEcho();
      rateInput.focus();
      rateInput.select();
    });
  });

  // Delete
  const modalHost = document.querySelector('[data-fx-delete-modal]');
  const confirm = modalHost ? getConfirmationModalElements(modalHost) : null;
  let deleteId: string | null = null;
  root.querySelectorAll<HTMLButtonElement>('[data-fx-delete]').forEach((button) => {
    button.addEventListener('click', () => {
      deleteId = button.dataset.id ?? null;
      const title = modalHost?.querySelector('[data-modal-title]');
      if (title) title.textContent = `Delete the ${button.dataset.label} rate?`;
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
      addToast('Rate deleted', 'success');
      await reloadCurrentPage();
    } catch (error) {
      showConfirmError(confirm.errorElement, errorMessage(error));
    } finally {
      setConfirmLoading(confirm.confirmButton, false);
    }
  });

  // CSV import
  const importForm = root.querySelector<HTMLFormElement>('[data-fx-import]');
  const textArea = root.querySelector<HTMLTextAreaElement>('[data-fx-import-text]');
  const fileInput = root.querySelector<HTMLInputElement>('[data-fx-import-file]');
  const previewArea = root.querySelector<HTMLElement>('[data-fx-preview-area]');
  const previewRows = root.querySelector<HTMLElement>('[data-fx-preview-rows]');
  const rowTemplate = root.querySelector<HTMLTemplateElement>('[data-fx-preview-row]');
  const summary = root.querySelector<HTMLElement>('[data-fx-preview-summary]');
  const importError = root.querySelector<HTMLElement>('[data-fx-import-error]');
  const importButton = root.querySelector<HTMLButtonElement>('[data-fx-import-confirm]');
  let parsed: FxCsvResult = { rows: [], valid: [] };

  const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

  const renderPreview = (): void => {
    if (!textArea || !previewArea || !previewRows || !rowTemplate || !summary || !importButton) {
      return;
    }
    parsed = parseFxCsv(textArea.value);
    showError(importError, null);
    previewArea.classList.remove('hidden');

    const fragment = document.createDocumentFragment();
    for (const row of parsed.rows) {
      const element = rowTemplate.content.firstElementChild?.cloneNode(true) as HTMLElement | null;
      if (!element) continue;
      const cell = (name: string) => element.querySelector<HTMLElement>(`[data-cell="${name}"]`);
      const previous = row.month ? stored[row.month] : undefined;
      const result = row.error
        ? `Skipped: ${row.error}`
        : previous === undefined
          ? 'New month'
          : previous === row.rate
            ? 'Same as stored'
            : `Replaces ${formatRateString(previous, quote)}`;
      cell('line')!.textContent = String(row.line);
      cell('month')!.textContent = row.month
        ? shortPeriodLabel(formatPeriodLabel(row.month))
        : row.raw;
      cell('rate')!.textContent = row.rate ? formatRateString(row.rate, quote) : '';
      cell('result')!.textContent = result;
      if (row.error) {
        cell('result')!.classList.add('text-danger', 'font-semibold');
        element.dataset.fxPreviewError = '';
      }
      fragment.append(element);
    }
    previewRows.replaceChildren(fragment);

    const skipped = parsed.rows.length - parsed.valid.length;
    summary.textContent =
      parsed.rows.length === 0
        ? 'Nothing to import. Paste rows or choose a file first.'
        : skipped === 0
          ? `${plural(parsed.valid.length, 'rate')} ready to import.`
          : `${plural(parsed.valid.length, 'rate')} ready to import. ${plural(skipped, 'row')} with errors will be skipped.`;
    importButton.disabled = parsed.valid.length === 0;
    importButton.textContent = `Import ${plural(parsed.valid.length, 'rate')}`;
  };

  importForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    renderPreview();
  });

  fileInput?.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file || !textArea) return;
    textArea.value = await file.text();
    fileInput.value = '';
    renderPreview();
  });

  importButton?.addEventListener('click', async () => {
    if (parsed.valid.length === 0) return;
    const label = importButton.textContent;
    setButtonLoading(importButton, true);
    try {
      await sendJson(ENDPOINT, 'POST', { rates: parsed.valid.map(toInput) });
      addToast(`${plural(parsed.valid.length, 'rate')} imported`, 'success');
      await reloadCurrentPage();
    } catch (error) {
      showError(importError, errorMessage(error));
      setButtonLoading(importButton, false);
      importButton.textContent = label;
    }
  });
}

onPageReady(initExchangeRates);
