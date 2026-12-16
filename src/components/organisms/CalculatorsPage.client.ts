import { durations, easings } from '@/lib/animation-utils';
import {
  attachAmountFormatter,
  formatAmountForDisplay,
  stripAmountFormatting,
} from '@/lib/formatting/amount-input';
import { isValidCurrency } from '@/lib/constants/currency';
import { sanitizeHtmlFragment } from '@/lib/dom/sanitize-fragment';
import { fetchPartial, PartialRequestError } from '@/lib/islands/fetch-partial.client';
import { canFormatPrincipal } from '@/lib/calculators/principal';
import { parseCalculatorTab, writeCalculatorTab } from '@/lib/calculators/tabs';

let pageController: AbortController | undefined;

function initCalculatorsPage(): void {
  pageController?.abort();
  const page = document.querySelector('[data-calculator-page]');
  if (!page) return;

  const controller = new AbortController();
  pageController = controller;
  const { signal } = controller;

  page.addEventListener(
    'tab-change',
    (event) => {
      const tab = parseCalculatorTab((event as CustomEvent<{ tabId: string }>).detail.tabId);
      page.querySelectorAll<HTMLElement>('[role="tabpanel"]').forEach((panel) => {
        panel.hidden = panel.id !== `${tab}-panel`;
      });
      const url = new URL(window.location.href);
      writeCalculatorTab(url.searchParams, tab);
      window.history.replaceState(window.history.state, '', url);
    },
    { signal }
  );

  const form = page.querySelector<HTMLFormElement>('#compound-calculator-form');
  if (!form) return;

  const principal = form.querySelector<HTMLInputElement>('#principal');
  const rate = form.querySelector<HTMLInputElement>('#rate');
  const years = form.querySelector<HTMLInputElement>('#years');
  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  const example = form.querySelector<HTMLButtonElement>('[data-calculator-example]');
  const error = form.querySelector<HTMLElement>('#calculator-error');
  const results = page.querySelector<HTMLElement>('#results-container');
  const resultsHeading = page.querySelector<HTMLElement>('#results-heading');
  const placeholder = page.querySelector<HTMLElement>('#calculator-result-placeholder');
  const context = page.querySelector<HTMLElement>('#calculator-context');
  const status = page.querySelector<HTMLElement>('#calculator-status');
  if (
    !principal ||
    !rate ||
    !years ||
    !submit ||
    !example ||
    !error ||
    !results ||
    !resultsHeading ||
    !placeholder ||
    !context ||
    !status
  ) {
    return;
  }

  const initialMessage = placeholder.textContent?.trim() ?? '';
  const currencyAttr = form.dataset.primaryCurrency;
  const currency = currencyAttr && isValidCurrency(currencyAttr) ? currencyAttr : 'IDR';
  const formatter = attachAmountFormatter(principal, currency, canFormatPrincipal);

  const principalValue = () => Number(stripAmountFormatting(principal.value, currency) || NaN);
  const fields = [
    {
      input: principal,
      isValid: () => {
        const value = principalValue();
        return (
          canFormatPrincipal(principal.value) &&
          Number.isFinite(value) &&
          value >= 0 &&
          value <= 1_000_000_000_000
        );
      },
      message: `Enter a number from 0 to 1 trillion in ${currency}.`,
    },
    {
      input: rate,
      isValid: () => rate.validity.valid,
      message: 'Enter a rate from 0 to 100 with up to two decimal places.',
    },
    {
      input: years,
      isValid: () => years.validity.valid,
      message: 'Enter a whole number from 1 to 50.',
    },
  ].map((field) => {
    field.input.setAttribute('aria-invalid', 'false');
    const messageElement = form.querySelector<HTMLElement>(`#${field.input.id}-error`);
    return {
      ...field,
      messageElement,
      messageText: messageElement?.querySelector('[data-error-text]'),
    };
  });

  let pending: AbortController | undefined;
  let resultAnimation: Animation | undefined;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const setBusy = (busy: boolean): void => {
    submit.textContent = busy ? 'Calculating…' : 'Calculate';
    submit.disabled = busy;
  };

  const cancelCalculation = (): void => {
    pending?.abort();
    pending = undefined;
    setBusy(false);
  };

  const showFieldError = (field: (typeof fields)[number], invalid: boolean): void => {
    field.input.setAttribute('aria-invalid', String(invalid));
    field.input.classList.toggle('input-invalid', invalid);
    if (!field.messageElement || !field.messageText) return;
    field.messageText.textContent = invalid ? field.message : '';
    field.messageElement.hidden = !invalid;
    if (invalid) field.input.setAttribute('aria-describedby', field.messageElement.id);
    else field.input.removeAttribute('aria-describedby');
  };

  const showPlaceholder = (message: string): void => {
    resultAnimation?.cancel();
    resultAnimation = undefined;
    results.replaceChildren();
    results.hidden = true;
    context.textContent = '';
    placeholder.textContent = message;
    placeholder.hidden = false;
  };

  const calculate = async (): Promise<void> => {
    if (pending) return;
    error.textContent = '';
    const invalidFields = fields.filter((field) => {
      const invalid = !field.isValid();
      showFieldError(field, invalid);
      return invalid;
    });
    if (invalidFields.length) {
      showPlaceholder('Correct the highlighted fields, then calculate again.');
      status.textContent =
        invalidFields.length === 1
          ? 'One field needs correction.'
          : `${invalidFields.length} fields need correction.`;
      invalidFields[0].input.focus();
      return;
    }

    const input = {
      principal: principalValue(),
      rate: rate.valueAsNumber,
      years: years.valueAsNumber,
    };

    const request = new AbortController();
    const origin = document.activeElement;
    pending = request;
    setBusy(true);
    const keepsFocus = () => {
      const active = document.activeElement;
      // Disabling a focused submit button can move focus to the body after this task.
      return (
        form.getClientRects().length > 0 &&
        (active === origin || (origin === submit && active === document.body))
      );
    };
    showPlaceholder('Calculating growth…');
    status.textContent = 'Calculating growth.';
    try {
      const html = await fetchPartial('/api/calculators/compound', {
        method: 'POST',
        json: input,
        signal: request.signal,
      });
      if (pending !== request) return;

      const fragment = sanitizeHtmlFragment(html);
      const balance = fragment.querySelector('#final-balance-card')?.textContent?.trim();
      const interest = fragment.querySelector('#total-interest-card')?.textContent?.trim();
      if (!balance || !interest) throw new Error('Incomplete calculator results');
      results.replaceChildren(fragment);
      results.hidden = false;
      placeholder.hidden = true;
      const period = input.years === 1 ? 'year' : 'years';
      context.textContent = `${input.years} ${period} · ${input.rate}% annual · ${currency}`;
      if (keepsFocus()) {
        resultsHeading.focus({ preventScroll: true });
        resultsHeading.scrollIntoView({ behavior: 'instant', block: 'nearest' });
      }
      status.textContent = `Final balance ${balance}. Total interest ${interest}.`;
      if (!reducedMotion.matches && results.getClientRects().length) {
        resultAnimation = results.animate([{ opacity: 0.65 }, { opacity: 1 }], {
          duration: durations.fast * 1000,
          easing: `cubic-bezier(${easings.default.join(', ')})`,
        });
      }
    } catch (cause) {
      if (pending !== request) return;
      showPlaceholder('Select Calculate to try again.');
      status.textContent = '';
      error.textContent =
        cause instanceof PartialRequestError
          ? cause.message
          : 'Failed to calculate. Please try again.';
    } finally {
      if (pending === request) {
        pending = undefined;
        setBusy(false);
        if (origin === submit && keepsFocus()) submit.focus({ preventScroll: true });
      }
    }
  };

  controller.signal.addEventListener(
    'abort',
    () => {
      formatter.cleanup();
      cancelCalculation();
      resultAnimation?.cancel();
    },
    { once: true }
  );
  reducedMotion.addEventListener('change', () => resultAnimation?.cancel(), { signal });

  form.addEventListener(
    'submit',
    (event) => {
      event.preventDefault();
      void calculate();
    },
    { signal }
  );

  form.addEventListener(
    'input',
    (event) => {
      const field = fields.find(({ input }) => input === event.target);
      if (field?.input.getAttribute('aria-invalid') === 'true' && field.isValid()) {
        showFieldError(field, false);
        status.textContent = '';
        if (fields.every(({ input }) => input.getAttribute('aria-invalid') !== 'true')) {
          showPlaceholder(initialMessage);
        }
      }
      if (pending || !results.hidden || error.textContent) {
        cancelCalculation();
        error.textContent = '';
        showPlaceholder('Scenario edited. Select Calculate to update the results.');
        status.textContent = 'Scenario edited. Calculate to update results.';
      }
    },
    { signal }
  );

  form.addEventListener(
    'reset',
    () => {
      cancelCalculation();
      fields.forEach((field) => showFieldError(field, false));
      error.textContent = '';
      showPlaceholder(initialMessage);
      status.textContent = 'Scenario cleared.';
      principal.focus();
    },
    { signal }
  );

  example.addEventListener(
    'click',
    () => {
      cancelCalculation();
      principal.value = formatAmountForDisplay(currency === 'IDR' ? '10000000' : '10000', currency);
      rate.value = '5';
      years.value = '5';
      form.requestSubmit();
    },
    { signal }
  );
}

initCalculatorsPage();
document.addEventListener('astro:page-load', initCalculatorsPage);
document.addEventListener('astro:before-swap', () => pageController?.abort());
