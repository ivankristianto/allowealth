import { maturityAfter } from '@/lib/accounts/deposit-row';
import { isValidCurrency, type Currency } from '@/lib/constants/currency';
import type { DepositTermsInput } from '@/lib/contracts/time-deposit';
import { plainRate, rateInput, readRateField, showRateError } from '@/lib/formatting/rate-input';

interface PayoutChoice {
  id: string;
  name: string;
  currency: string;
}

function todayIso(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

function input(field: HTMLElement, name: string): HTMLInputElement | null {
  return field.querySelector<HTMLInputElement>(`[name="${name}"]`);
}

function chosenTerm(field: HTMLElement): string {
  return field.querySelector<HTMLInputElement>('input[name="deposit_term"]:checked')?.value ?? '';
}

function fillMaturityFromTerm(field: HTMLElement): void {
  const months = Number(chosenTerm(field));
  const start = input(field, 'deposit_start');
  const maturity = input(field, 'deposit_maturity');
  if (!Number.isInteger(months) || months <= 0 || !start?.value || !maturity) return;
  maturity.value = maturityAfter(start.value, months);
}

function fillPayoutChoices(field: HTMLElement, currency: string): void {
  const select = field.querySelector<HTMLSelectElement>('[data-deposit-payout]');
  if (!select) return;
  let choices: PayoutChoice[] = [];
  try {
    choices = JSON.parse(field.dataset.depositAccounts ?? '[]') as PayoutChoice[];
  } catch {
    choices = [];
  }
  const kept = select.value;
  const none = document.createElement('option');
  none.value = '';
  none.textContent = 'Not set';
  const options = choices
    .filter((choice) => choice.currency === currency)
    .map((choice) => {
      const option = document.createElement('option');
      option.value = choice.id;
      option.textContent = choice.name;
      return option;
    });
  select.replaceChildren(none, ...options);
  select.value = options.some((option) => option.value === kept) ? kept : '';
}

export function syncDepositTerms(
  field: HTMLFieldSetElement,
  show: boolean,
  currency: string
): void {
  field.classList.toggle('hidden', !show);
  field.disabled = !show;
  const rate = input(field, 'deposit_rate');
  if (rate) showRateError(rate, null);
  if (!show) return;
  if (rate) rateInput(rate, depositCurrency(currency));
  fillPayoutChoices(field, currency);
  const start = input(field, 'deposit_start');
  if (start && !start.value) start.value = todayIso();
  if (!input(field, 'deposit_maturity')?.value) fillMaturityFromTerm(field);
}

function depositCurrency(code: string): Currency {
  return isValidCurrency(code) ? code : 'IDR';
}

export function checkDepositRate(field: HTMLFieldSetElement, currency: Currency): boolean {
  const rate = input(field, 'deposit_rate');
  return !rate || readRateField(rate, currency, true) !== null;
}

export function bindDepositTerms(field: HTMLFieldSetElement): void {
  field.addEventListener('change', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    if (target.name === 'deposit_maturity') {
      const byDate = field.querySelector<HTMLInputElement>(
        'input[name="deposit_term"][value="date"]'
      );
      if (byDate) byDate.checked = true;
    } else if (target.name === 'deposit_term' || target.name === 'deposit_start') {
      fillMaturityFromTerm(field);
    }
  });
}

export function readDepositTerms(form: FormData): DepositTermsInput | string {
  const rate = plainRate(String(form.get('deposit_rate') ?? ''));
  const start = String(form.get('deposit_start') ?? '');
  const maturity = String(form.get('deposit_maturity') ?? '');
  if (!rate) return 'Enter the deposit rate.';
  if (!start || !maturity) return 'Enter when the deposit was placed and when it matures.';
  if (maturity <= start) return 'The deposit must mature after the day it is placed.';
  const frequency = form.get('deposit_frequency') === 'monthly' ? 'monthly' : 'at_maturity';
  const payout = String(form.get('deposit_payout') ?? '');
  return {
    coupon_rate_pct: rate,
    purchase_date: start,
    maturity_date: maturity,
    frequency,
    payout_account_id: payout || null,
  };
}
