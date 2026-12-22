import { addMonths } from '@/lib/finance/months';
import { formatPeriodLabel, shortPeriodLabel } from '@/lib/utils/date';
import { CURRENCY_META, type Currency } from '@/lib/constants/currency';
import { RATE_DECIMALS } from '@/lib/validation/rate';
import { isAmountAbove } from './plain-amount';

export const MAX_AMOUNT = '1000000000000';
export const MAX_RATE = '100';
export const MAX_MONTHS = 600;

const count = (amount: number, unit: string) => `${amount} ${unit}${amount === 1 ? '' : 's'}`;

export function monthName(thisMonth: string, months: number): string {
  return shortPeriodLabel(formatPeriodLabel(addMonths(thisMonth, months)));
}

export function termText(months: number): string {
  const years = Math.floor(months / 12);
  const rest = months % 12;
  return [years && count(years, 'year'), rest && count(rest, 'month')].filter(Boolean).join(' ');
}

export function shareText(part: string, whole: string): string {
  const share = (Number(part) / Number(whole)) * 100;
  return share > 0 && share < 1 ? 'less than 1%' : `${Math.round(share)}%`;
}

export function rateText(rate: string, currency: Currency): string {
  return `${rate.replace('.', CURRENCY_META[currency].decimalSeparator)}%`;
}

export function amountProblem(value: string, currency: Currency): string | null {
  if (value === '') return null;
  const valid = /^\d+(\.\d+)?$/.test(value) && !isAmountAbove(value, MAX_AMOUNT);
  return valid ? null : `Enter an amount from 0 to 1 trillion in ${currency}.`;
}

export function rateProblem(value: string, currency: Currency): string | null {
  if (value === '') return null;
  const [, fraction = ''] = value.split('.');
  const valid =
    /^\d+(\.\d+)?$/.test(value) &&
    fraction.length <= RATE_DECIMALS &&
    !isAmountAbove(value, MAX_RATE);
  const example = `6${CURRENCY_META[currency].decimalSeparator}25`;
  return valid
    ? null
    : `Type a rate from 0 to ${MAX_RATE}, with up to ${RATE_DECIMALS} decimals, for example ${example}.`;
}

export function termProblem(value: string): string | null {
  if (value === '') return null;
  const months = Number(value);
  return months >= 1 && months <= MAX_MONTHS ? null : 'Enter a term from 1 month to 50 years.';
}
