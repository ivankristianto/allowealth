import { onPageReady } from '@/lib/page-lifecycle.client';
import type { Currency } from '@/lib/constants/currency';
import {
  defaultInterestCategory,
  maturityAfter,
  type DepositDialogData,
} from '@/lib/accounts/deposit-row';
import { formatCurrency } from '@/lib/formatting/currency-client';
import {
  attachAmountFormatter,
  stripAmountFormatting,
  type AmountFormatterHandle,
} from '@/lib/formatting/amount-input';
import { plainRate, rateInput, readRateField, showRateError } from '@/lib/formatting/rate-input';

type Kind = 'rollover' | 'close';

interface ChoiceAccount {
  id: string;
  name: string;
  currency: string;
}

const amountFormatters = new WeakMap<HTMLInputElement, AmountFormatterHandle>();

const DIALOG_IDS: Record<Kind, string> = {
  rollover: 'deposit-rollover-modal',
  close: 'deposit-close-modal',
};

function readJson<T>(value: string | undefined, fallback: T): T {
  try {
    return value ? (JSON.parse(value) as T) : fallback;
  } catch {
    return fallback;
  }
}

function shiftDay(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function formatDay(isoDate: string): string {
  return new Date(`${isoDate}T00:00:00`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function fillAccountOptions(
  select: HTMLSelectElement,
  accounts: ChoiceAccount[],
  currency: string,
  selectedId: string
): void {
  const options = accounts
    .filter((account) => account.currency === currency)
    .map((account) => {
      const option = document.createElement('option');
      option.value = account.id;
      option.textContent = account.name;
      option.selected = account.id === selectedId;
      return option;
    });
  if (!options.some((option) => option.selected)) {
    const choose = document.createElement('option');
    choose.value = '';
    choose.textContent = 'Choose an account';
    choose.selected = true;
    choose.disabled = true;
    options.unshift(choose);
  }
  select.replaceChildren(...options);
}

export function rolloverBody(form: FormData, currency: Currency, withInterest: boolean) {
  return {
    maturity_date: String(form.get('maturity_date') ?? ''),
    coupon_rate_pct: plainRate(String(form.get('coupon_rate_pct') ?? '')),
    interest: withInterest
      ? {
          amount: stripAmountFormatting(String(form.get('interest_amount') ?? ''), currency),
          landing_account_id: String(form.get('landing_account_id') ?? ''),
          category_id: String(form.get('category_id') ?? ''),
        }
      : null,
  };
}

export function closeBody(form: FormData, currency: Currency, withInterest: boolean) {
  return {
    landing_account_id: String(form.get('landing_account_id') ?? ''),
    interest: withInterest
      ? {
          amount: stripAmountFormatting(String(form.get('interest_amount') ?? ''), currency),
          category_id: String(form.get('category_id') ?? ''),
        }
      : null,
  };
}

function open(kind: Kind, deposit: DepositDialogData, root: HTMLElement): void {
  const dialog = document.getElementById(DIALOG_IDS[kind]);
  if (!(dialog instanceof HTMLDialogElement)) return;
  const form = dialog.querySelector<HTMLFormElement>(`[data-deposit-form="${kind}"]`);
  if (!form) return;
  form.reset();
  dialog.dataset.depositId = deposit.id;
  dialog.dataset.depositCurrency = deposit.currency;
  const currency = deposit.currency as Currency;

  for (const [name, value] of Object.entries({
    name: deposit.name,
    maturity: formatDay(deposit.maturityDate),
    balance: formatCurrency(deposit.balance, currency, { trimZeroFraction: true }),
  })) {
    dialog.querySelectorAll(`[data-deposit-field="${name}"]`).forEach((node) => {
      node.textContent = value;
    });
  }

  const accounts = readJson<ChoiceAccount[]>(root.dataset.depositAccounts, []);
  const categories = readJson<Array<{ id: string; name: string }>>(
    root.dataset.depositCategories,
    []
  );
  const landing = form.querySelector<HTMLSelectElement>('[data-deposit-accounts-select]');
  if (landing) fillAccountOptions(landing, accounts, deposit.currency, deposit.payoutAccountId);
  const category = form.querySelector<HTMLSelectElement>('[data-deposit-categories-select]');
  if (category) category.value = defaultInterestCategory(categories);

  const withInterest = deposit.interestOpen && deposit.interest !== null;
  const interestFields = form.querySelector<HTMLFieldSetElement>('[data-deposit-interest]');
  if (interestFields) {
    interestFields.hidden = !withInterest;
    interestFields.disabled = !withInterest;
  }
  const amount = form.querySelector<HTMLInputElement>('input[name="interest_amount"]');
  if (amount) {
    amountFormatters.get(amount)?.updateCurrency(currency);
    amount.value = withInterest ? (deposit.interest ?? '') : '';
    amount.dispatchEvent(new Event('input', { bubbles: true }));
  }
  form.dataset.withInterest = withInterest ? 'true' : 'false';

  if (kind === 'rollover') {
    const rate = form.querySelector<HTMLInputElement>('input[name="coupon_rate_pct"]');
    if (rate) {
      rate.value = String(Number(deposit.ratePct));
      rateInput(rate, currency);
      showRateError(rate, null);
    }
    const maturity = form.querySelector<HTMLInputElement>('input[name="maturity_date"]');
    const preset = form.querySelector<HTMLInputElement>(
      `input[name="term"][value="${deposit.termMonths}"]`
    );
    const chosen =
      preset ?? form.querySelector<HTMLInputElement>('input[name="term"][value="date"]');
    if (chosen) chosen.checked = true;
    form.dataset.termStart = deposit.maturityDate;
    if (maturity) {
      maturity.min = shiftDay(deposit.maturityDate, 1);
      maturity.value = maturityAfter(deposit.maturityDate, deposit.termMonths);
    }
  }

  const error = form.querySelector<HTMLElement>('[data-deposit-error]');
  if (error) {
    error.textContent = '';
    error.classList.add('hidden');
  }
  dialog.showModal();
}

async function submit(kind: Kind, form: HTMLFormElement): Promise<void> {
  const dialog = form.closest('dialog');
  const id = dialog?.dataset.depositId;
  if (!dialog || !id) return;
  const currency = (dialog.dataset.depositCurrency ?? 'IDR') as Currency;
  const withInterest = form.dataset.withInterest === 'true';
  const rate = form.querySelector<HTMLInputElement>('input[name="coupon_rate_pct"]');
  if (kind === 'rollover' && rate && readRateField(rate, currency, true) === null) return;
  const data = new FormData(form);
  const body =
    kind === 'rollover'
      ? rolloverBody(data, currency, withInterest)
      : closeBody(data, currency, withInterest);
  const error = form.querySelector<HTMLElement>('[data-deposit-error]');
  const landing = form.querySelector<HTMLSelectElement>('[data-deposit-accounts-select]');
  if (landing && !landing.disabled && !landing.closest('fieldset:disabled') && !landing.value) {
    if (error) {
      error.textContent = 'Choose the account the money goes to.';
      error.classList.remove('hidden');
    }
    landing.focus();
    return;
  }
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (button) button.disabled = true;
  const [{ csrfFetch }, { addToast }, { announceAccountsChanged }] = await Promise.all([
    import('@/lib/csrf-client'),
    import('@lib/stores/toastStore'),
    import('@/lib/accounts/accounts-changed.client'),
  ]);
  try {
    const response = await csrfFetch(`/api/accounts/${id}/time-deposit/${kind}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const payload = (await response.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      throw new Error(payload.error?.message ?? 'Could not save. Try again.');
    }
    dialog.close();
    addToast(kind === 'rollover' ? 'Next term started' : 'Deposit closed', 'success');
    announceAccountsChanged();
  } catch (caught) {
    if (error) {
      error.textContent = caught instanceof Error ? caught.message : 'Could not save. Try again.';
      error.classList.remove('hidden');
    }
  } finally {
    if (button) button.disabled = false;
  }
}

export function initTimeDepositDialogs(): void {
  onPageReady((signal) => {
    const root = document.querySelector<HTMLElement>('[data-deposit-dialogs]');
    if (!root) return;

    for (const input of root.querySelectorAll<HTMLInputElement>('input[name="interest_amount"]')) {
      if (!amountFormatters.has(input)) amountFormatters.set(input, attachAmountFormatter(input));
    }

    document.addEventListener(
      'click',
      (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const trigger = target?.closest<HTMLElement>(
          '[data-deposit-rollover], [data-deposit-close]'
        );
        if (!trigger) return;
        const kind: Kind = trigger.hasAttribute('data-deposit-rollover') ? 'rollover' : 'close';
        const deposit = readJson<DepositDialogData | null>(
          kind === 'rollover' ? trigger.dataset.depositRollover : trigger.dataset.depositClose,
          null
        );
        if (!deposit) return;
        event.preventDefault();
        open(kind, deposit, root);
      },
      { signal }
    );

    const rollover = root.querySelector<HTMLFormElement>('[data-deposit-form="rollover"]');
    rollover?.addEventListener('change', (event) => {
      const input = event.target;
      if (!(input instanceof HTMLInputElement)) return;
      const maturity = rollover.querySelector<HTMLInputElement>('input[name="maturity_date"]');
      if (input.name === 'maturity_date') {
        const date = rollover.querySelector<HTMLInputElement>('input[name="term"][value="date"]');
        if (date) date.checked = true;
      } else if (input.name === 'term' && input.value !== 'date' && maturity) {
        const start = rollover.dataset.termStart;
        if (start) maturity.value = maturityAfter(start, Number(input.value));
      }
    });

    for (const kind of ['rollover', 'close'] as const) {
      root
        .querySelector<HTMLFormElement>(`[data-deposit-form="${kind}"]`)
        ?.addEventListener('submit', (event) => {
          event.preventDefault();
          void submit(kind, event.currentTarget as HTMLFormElement);
        });
    }
  });
}
