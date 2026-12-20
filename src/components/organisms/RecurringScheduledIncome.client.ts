/** Recurring's scheduled income: record an open holding payment, or end a template that repeats one. */
import { csrfFetch } from '@/lib/csrf-client';
import type { OpenPayment } from '@/lib/contracts/schedule';
import { replaceWithSanitizedHtml } from '@/lib/dom/sanitize-fragment';
import { fetchPartial, PartialRequestError } from '@/lib/islands/fetch-partial.client';
import { onPageReady } from '@/lib/page-lifecycle.client';
import { addToast } from '@/lib/stores/toastStore';
import { fillPaymentForm, submitPayment } from './scheduled-payment.client';

async function refresh(region: HTMLElement): Promise<void> {
  region.setAttribute('aria-busy', 'true');
  try {
    replaceWithSanitizedHtml(region, await fetchPartial('/api/schedule/payments'));
  } catch (error) {
    addToast(
      error instanceof PartialRequestError
        ? error.message
        : 'Scheduled income could not be reloaded.',
      'error'
    );
  } finally {
    region.removeAttribute('aria-busy');
  }
}

function openRecord(dialog: HTMLDialogElement, trigger: HTMLElement): void {
  const form = dialog.querySelector<HTMLFormElement>('[data-payment-form]');
  if (!form || !trigger.dataset.recordPayment) return;
  fillPaymentForm(form, JSON.parse(trigger.dataset.recordPayment) as OpenPayment);
  const subtitle = dialog.querySelector('[data-payment-subtitle]');
  if (subtitle) subtitle.textContent = trigger.dataset.paymentTitle ?? '';
  dialog.showModal();
  form.querySelector<HTMLInputElement>('input[name="amount"]')?.focus();
}

async function completeTemplate(button: HTMLElement, region: HTMLElement): Promise<void> {
  const id = button.dataset.completeTemplate;
  if (!id || button.getAttribute('aria-disabled') === 'true') return;
  button.setAttribute('aria-disabled', 'true');
  const response = await csrfFetch(`/api/recurring/${encodeURIComponent(id)}/complete`, {
    method: 'POST',
  }).catch(() => null);
  button.removeAttribute('aria-disabled');
  if (!response?.ok) return void addToast('The recurring income could not be ended.', 'error');
  addToast(`${button.dataset.templateName ?? 'Recurring income'} marked completed`, 'success');
  await refresh(region);
  // The queue and the template list show the new status
  window.dispatchEvent(new CustomEvent('recurring:templates-updated'));
}

function initScheduledIncome(signal: AbortSignal): void {
  const region = document.querySelector<HTMLElement>('[data-scheduled-income-region]');
  const dialog = document.querySelector<HTMLDialogElement>('#scheduled-payment-modal');
  if (!region || !dialog) return;

  region.addEventListener(
    'click',
    (event) => {
      const target = event.target as HTMLElement;
      const record = target.closest<HTMLElement>('[data-record-payment]');
      if (record) return openRecord(dialog, record);
      const complete = target.closest<HTMLElement>('[data-complete-template]');
      if (complete) void completeTemplate(complete, region);
    },
    { signal }
  );
  dialog.addEventListener(
    'click',
    (event) => {
      if ((event.target as HTMLElement).closest('[data-payment-cancel]')) dialog.close();
    },
    { signal }
  );
  dialog.addEventListener(
    'submit',
    (event) => {
      const form = event.target as HTMLFormElement;
      if (!form.matches('[data-payment-form]')) return;
      event.preventDefault();
      void submitPayment(form).then(async (recorded) => {
        if (!recorded) return;
        dialog.close();
        addToast('Payment recorded', 'success');
        await refresh(region);
        // The Schedules list moves the holding on to its next payment
        window.dispatchEvent(new CustomEvent('recurring:templates-updated'));
      });
    },
    // Capture: the client router's own document listener submits any form not prevented by then
    { signal, capture: true }
  );
}

onPageReady(initScheduledIncome);
