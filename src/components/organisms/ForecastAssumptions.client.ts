import { getCsrfHeaders } from '@/lib/csrf-client';
import { isValidCurrency } from '@/lib/constants/currency';
import {
  FORECAST_ASSUMPTIONS_SAVED,
  validateForecastAssumptions,
} from '@/lib/forecast/assumptions';
import {
  attachAmountFormatter,
  formatAmountForDisplay,
  stripAmountFormatting,
} from '@/lib/formatting/amount-input';
import { formatCurrency } from '@/lib/formatting/currency-client';
import { onPageReady } from '@/lib/page-lifecycle.client';

onPageReady((signal) => {
  const container = document.querySelector<HTMLElement>('[data-forecast-assumptions]');
  const form = container?.querySelector('form');
  const topup = form?.querySelector<HTMLInputElement>('#forecast-topup');
  const rate = form?.querySelector<HTMLInputElement>('#forecast-apy');
  const reset = form?.querySelector<HTMLButtonElement>('[data-forecast-reset]');
  const apply = form?.querySelector<HTMLButtonElement>('button[type="submit"]');
  const summary = container?.querySelector('[data-forecast-assumption-summary]');
  const status = form?.querySelector('[data-forecast-assumption-status]');
  const error = form?.querySelector('[data-forecast-assumption-error]');
  if (!container || !form || !topup || !rate || !reset || !apply || !summary || !status || !error)
    return;

  const currency =
    container.dataset.currency && isValidCurrency(container.dataset.currency)
      ? container.dataset.currency
      : 'IDR';
  const formatter = attachAmountFormatter(topup, currency);
  signal.addEventListener('abort', () => formatter.cleanup(), { once: true });
  let saving = false;

  const save = async () => {
    if (saving || !form.reportValidity()) return;
    const monthlyTopup = Number(stripAmountFormatting(topup.value, currency));
    const annualRate = rate.valueAsNumber;
    const validationError = validateForecastAssumptions(monthlyTopup, annualRate);
    status.textContent = '';
    error.textContent = validationError ?? '';
    if (validationError) return;

    saving = true;
    const focusedButton = [apply, reset].find((button) => button === document.activeElement);
    apply.disabled = true;
    reset.disabled = true;
    topup.readOnly = true;
    rate.readOnly = true;
    status.textContent = 'Saving assumptions…';
    try {
      const response = await fetch('/api/workspace/settings', {
        method: 'PUT',
        headers: getCsrfHeaders({ 'Content-Type': 'application/json' }),
        credentials: 'include',
        body: JSON.stringify({
          forecastMonthlyTopup: monthlyTopup,
          forecastAnnualRate: annualRate,
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error?.message || 'Could not save forecast assumptions.');
      }

      if (!signal.aborted && form.isConnected) {
        summary.textContent = ` · ${formatCurrency(monthlyTopup, currency)} / month · ${annualRate}%`;
        status.textContent = 'Assumptions saved.';
        document.dispatchEvent(new CustomEvent(FORECAST_ASSUMPTIONS_SAVED));
      }
    } catch (cause) {
      status.textContent = '';
      error.textContent =
        cause instanceof Error ? cause.message : 'Could not save forecast assumptions.';
    } finally {
      saving = false;
      apply.disabled = false;
      reset.disabled = false;
      if (document.activeElement === document.body) focusedButton?.focus();
      topup.readOnly = false;
      rate.readOnly = false;
    }
  };

  form.addEventListener(
    'submit',
    (event) => {
      event.preventDefault();
      void save();
    },
    { signal }
  );
  reset.addEventListener(
    'click',
    () => {
      if (saving) return;
      topup.value = formatAmountForDisplay(container.dataset.defaultTopup ?? '0', currency);
      rate.value = container.dataset.defaultRate ?? '0';
      void save();
    },
    { signal }
  );
});
