/** Recurring's scheduled payments: record one from the queue or calendar, or end a duplicate template. */
import { csrfFetch } from '@/lib/csrf-client';
import type { OpenPayment } from '@/lib/contracts/schedule';
import { onPageReady } from '@/lib/page-lifecycle.client';
import { addToast } from '@/lib/stores/toastStore';
import { fillPaymentForm, submitPayment } from './scheduled-payment.client';

// RecurringPage reloads the queue, calendar, totals and Schedules list on this event
const refreshRecurring = () => window.dispatchEvent(new CustomEvent('recurring:templates-updated'));

function openRecord(dialog: HTMLDialogElement, trigger: HTMLElement): void {
  const form = dialog.querySelector<HTMLFormElement>('[data-payment-form]');
  if (!form || !trigger.dataset.recordPayment) return;
  fillPaymentForm(form, JSON.parse(trigger.dataset.recordPayment) as OpenPayment);
  const subtitle = dialog.querySelector('[data-payment-subtitle]');
  if (subtitle) subtitle.textContent = trigger.dataset.paymentTitle ?? '';
  dialog.showModal();
  form.querySelector<HTMLInputElement>('input[name="amount"]')?.focus();
}

async function completeTemplate(button: HTMLElement): Promise<void> {
  const id = button.dataset.completeTemplate;
  if (!id || button.getAttribute('aria-disabled') === 'true') return;
  button.setAttribute('aria-disabled', 'true');
  const response = await csrfFetch(`/api/recurring/${encodeURIComponent(id)}/complete`, {
    method: 'POST',
  }).catch(() => null);
  button.removeAttribute('aria-disabled');
  if (!response?.ok) return void addToast('The recurring income could not be ended.', 'error');
  addToast(`${button.dataset.templateName ?? 'Recurring income'} marked completed`, 'success');
  refreshRecurring();
}

function initScheduledPayments(signal: AbortSignal): void {
  const page = document.getElementById('recurring-page');
  const dialog = document.querySelector<HTMLDialogElement>('#scheduled-payment-modal');
  if (!page || !dialog) return;

  // Delegated: the queue and calendar regions are replaced on every reload
  page.addEventListener(
    'click',
    (event) => {
      const target = event.target as HTMLElement;
      const record = target.closest<HTMLElement>('[data-record-payment]');
      if (record) return openRecord(dialog, record);
      const complete = target.closest<HTMLElement>('[data-complete-template]');
      if (complete) void completeTemplate(complete);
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
      void submitPayment(form).then((recorded) => {
        if (!recorded) return;
        dialog.close();
        addToast('Payment recorded', 'success');
        refreshRecurring();
      });
    },
    // Capture: the client router's own document listener submits any form not prevented by then
    { signal, capture: true }
  );
}

onPageReady(initScheduledPayments);
