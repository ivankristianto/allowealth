import { CURRENCY_META, type Currency } from '@/lib/constants/currency';
import { RATE_DECIMALS, RATE_PATTERN } from '@/lib/validation/rate';

function separatorOf(currency: Currency): string {
  return CURRENCY_META[currency].decimalSeparator;
}

export function formatRateForTyping(value: string, currency: Currency): string {
  const cleaned = value.replace(/[^\d.,]/g, '');
  const separatorAt = Math.max(cleaned.lastIndexOf('.'), cleaned.lastIndexOf(','));
  if (separatorAt === -1) return cleaned.replace(/^0+(?=\d)/, '');
  const integer =
    cleaned
      .slice(0, separatorAt)
      .replace(/\D/g, '')
      .replace(/^0+(?=\d)/, '') || '0';
  const fraction = cleaned
    .slice(separatorAt + 1)
    .replace(/\D/g, '')
    .slice(0, RATE_DECIMALS);
  return `${integer}${separatorOf(currency)}${fraction}`;
}

export function formatRateForDisplay(stored: string, currency: Currency): string {
  return stored.replace('.', separatorOf(currency));
}

export function plainRate(value: string): string {
  return value.trim().replace(',', '.');
}

export function rateError(plain: string, currency: Currency): string | null {
  if (RATE_PATTERN.test(plain)) return null;
  const separator = separatorOf(currency);
  return `Type the rate as a number below 100, with up to ${RATE_DECIMALS} decimals, for example 6${separator}25.`;
}

export interface RateFormatterHandle {
  cleanup: () => void;
  updateCurrency: (currency: Currency) => void;
}

export function attachRateFormatter(
  input: HTMLInputElement,
  currency: Currency
): RateFormatterHandle {
  let current = currency;
  let accepted = input.value;
  const separators = (value: string) => value.replace(/[^.,]/g, '').length;
  function handleInput() {
    const before = input.value;
    const caret = input.selectionStart ?? before.length;
    const secondSeparator = separators(accepted) === 1 && separators(before) > 1;
    const formatted = secondSeparator ? accepted : formatRateForTyping(before, current);
    accepted = formatted;
    if (formatted === before) return;
    input.value = formatted;
    const next = Math.max(0, caret + (formatted.length - before.length));
    input.setSelectionRange(next, next);
  }
  input.addEventListener('input', handleInput);
  return {
    cleanup: () => input.removeEventListener('input', handleInput),
    updateCurrency: (next: Currency) => {
      input.value = formatRateForDisplay(plainRate(input.value), next);
      accepted = input.value;
      current = next;
    },
  };
}
