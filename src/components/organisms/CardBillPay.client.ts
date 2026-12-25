import { isValidCurrency, type Currency } from '@/lib/constants/currency';
import { csrfFetch } from '@/lib/csrf-client';
import {
  attachAmountFormatter,
  formatAmountForDisplay,
  stripAmountFormatting,
} from '@/lib/formatting/amount-input';
import { onPageReady } from '@/lib/page-lifecycle.client';
import { addToast } from '@/lib/stores/toastStore';
import type { UpcomingCardBill } from '@/lib/recurring/card-bills';
import {
  LATE_NETWORK_ERROR,
  NETWORK_ERROR,
  entryIdOf,
  forgetEntryId,
  readRefusal,
  showEntryError,
} from '@/lib/transactions/retry-safe-entry.client';

function initCardBillPay(signal: AbortSignal): void {
  const dialog = document.querySelector<HTMLDialogElement>('#card-bill-pay-modal');
  const form = dialog?.querySelector<HTMLFormElement>('[data-card-bill-pay-form]');
  const from = form?.querySelector<HTMLSelectElement>('[data-card-bill-from]');
  const amount = form?.querySelector<HTMLInputElement>('input[name="amount"]');
  if (!dialog || !form || !from || !amount) return;
  const summary = form.querySelector<HTMLElement>('[data-card-bill-summary]');
  const noAccount = form.querySelector<HTMLElement>('[data-card-bill-no-account]');
  const error = form.querySelector<HTMLElement>('[data-card-bill-error]');
  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  const formatter = attachAmountFormatter(amount);
  let currency: Currency = 'IDR';
  let activePayment: symbol | null = null;
  let refreshOnClose = false;

  const refreshPage = () => document.dispatchEvent(new CustomEvent('transactions-changed'));
  const refreshOnceClosed = () => {
    if (dialog.open) refreshOnClose = true;
    else refreshPage();
  };
  const startNewPayment = () => {
    forgetEntryId(form);
    activePayment = null;
    if (error) error.hidden = true;
  };

  const open = (bill: UpcomingCardBill) => {
    startNewPayment();
    currency = isValidCurrency(bill.currency) ? bill.currency : 'IDR';
    formatter.updateCurrency(currency);
    const hiddenField = (name: string) =>
      form.querySelector<HTMLInputElement>(`input[type="hidden"][name="${name}"]`);
    const toAccount = hiddenField('toAccountId');
    const statement = hiddenField('cardStatementDate');
    if (toAccount) toAccount.value = bill.accountId;
    if (statement) statement.value = bill.statementDate;
    let firstMatch: HTMLOptionElement | null = null;
    for (const option of Array.from(from.options)) {
      const matches = option.dataset.currency === bill.currency;
      option.hidden = !matches;
      option.disabled = !matches;
      if (matches && !firstMatch) firstMatch = option;
    }
    from.value = firstMatch?.value ?? '';
    if (noAccount) noAccount.hidden = firstMatch !== null;
    if (submit) submit.disabled = firstMatch === null;
    amount.value = formatAmountForDisplay(bill.remaining, currency);
    if (summary) {
      summary.textContent = `${bill.accountName}, statement of ${bill.statementDate}, due ${bill.dueDate}.`;
    }
    dialog.showModal();
    amount.focus();
  };

  document.addEventListener(
    'click',
    (event) => {
      const trigger = (event.target as HTMLElement).closest<HTMLElement>('[data-pay-card-bill]');
      if (!trigger?.dataset.payCardBill) return;
      event.preventDefault();
      open(JSON.parse(trigger.dataset.payCardBill) as UpcomingCardBill);
    },
    { signal }
  );
  form.querySelector('[data-card-bill-cancel]')?.addEventListener('click', () => dialog.close(), {
    signal,
  });
  dialog.addEventListener(
    'close',
    () => {
      if (!dialog.open) startNewPayment();
      if (refreshOnClose) refreshPage();
      refreshOnClose = false;
    },
    { signal }
  );
  form.addEventListener(
    'submit',
    (event) => {
      event.preventDefault();
      const data = new FormData(form);
      const body = {
        fromAccountId: String(data.get('fromAccountId') ?? ''),
        toAccountId: String(data.get('toAccountId') ?? ''),
        cardStatementDate: String(data.get('cardStatementDate') ?? ''),
        amount: stripAmountFormatting(String(data.get('amount') ?? ''), currency),
      };
      if (submit?.disabled) return;
      if (submit) submit.disabled = true;
      const payment = Symbol('payment');
      activePayment = payment;
      const formWasReset = () => activePayment !== payment;
      void csrfFetch('/api/accounts/transfer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': entryIdOf(form) },
        body: JSON.stringify(body),
      })
        .then(async (response) => {
          const result = await response.json();
          if (response.ok) {
            addToast('Card payment recorded', 'success');
            refreshOnceClosed();
            if (!formWasReset()) dialog.close();
            return;
          }
          const fallback = 'The payment could not be recorded.';
          if (formWasReset()) {
            addToast(result.error?.message || fallback, 'error');
            refreshOnceClosed();
            return;
          }
          showEntryError(form, error, readRefusal(form, result.error, fallback), () =>
            dialog.close()
          );
        })
        .catch(() => {
          refreshOnceClosed();
          if (formWasReset()) addToast(LATE_NETWORK_ERROR, 'error');
          else showEntryError(form, error, { message: NETWORK_ERROR });
        })
        .finally(() => {
          if (submit && !formWasReset()) submit.disabled = false;
        });
    },
    { signal, capture: true }
  );
}

onPageReady(initCardBillPay);
