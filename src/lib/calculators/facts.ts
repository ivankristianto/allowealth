import type { Currency } from '@/lib/constants/currency';
import { formatMoneyString } from '@/lib/fire/format';
import { subtractAmounts } from './plain-amount';
import type { CalculatorFact } from './view';
import { termText } from './wording';

const monthsText = (months: number) => termText(months) || '0 months';

export function factText(fact: CalculatorFact, currency: Currency): string {
  if ('amount' in fact) return formatMoneyString(fact.amount, currency);
  return 'months' in fact ? monthsText(fact.months) : fact.text;
}

function signedAmount(now: string, kept: string, currency: Currency): string {
  const difference = subtractAmounts(now, kept);
  const text = formatMoneyString(difference, currency);
  return difference.startsWith('-') || !/[1-9]/.test(difference) ? text : `+${text}`;
}

function signedMonths(difference: number): string {
  const sign = difference === 0 ? '' : difference > 0 ? '+' : '-';
  return sign + monthsText(Math.abs(difference));
}

export function factDifference(
  now: CalculatorFact,
  kept: CalculatorFact | undefined,
  currency: Currency
): string | null {
  if (!kept) return null;
  if ('amount' in now && 'amount' in kept) return signedAmount(now.amount, kept.amount, currency);
  if ('months' in now && 'months' in kept) return signedMonths(now.months - kept.months);
  return null;
}
