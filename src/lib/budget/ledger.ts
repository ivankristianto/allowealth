import { CURRENCY_META, type Currency } from '@/lib/constants/currency';
import {
  decimalAbs,
  decimalCompare,
  decimalPercentage,
  decimalRound,
  decimalSubtract,
} from '@/lib/utils/decimal';
import { hidesDecimals } from '@/lib/formatting/currency-core';
import { calculateBudgetStatus } from './alerts';
import type { BudgetOverview } from '@/services/budget.service';

const percent = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });
const integerFormatters = new Map<Currency, Intl.NumberFormat>();

export function formatBudgetPercent(value: number): string {
  return `${percent.format(value)}%`;
}

export function formatBudgetMoney(value: string | number, currency: Currency): string {
  const { decimals, decimalSeparator, locale, symbol } = CURRENCY_META[currency];
  const signed = String(value);
  const absolute = decimalAbs(signed);
  const [integer = '0', storedFraction = ''] = (
    hidesDecimals(currency)
      ? decimalRound(absolute, 0)
      : decimalRound(absolute, Math.max(decimals, 2))
  ).split('.');
  const fraction =
    storedFraction.length > decimals && /^0+$/.test(storedFraction)
      ? storedFraction.slice(0, decimals)
      : storedFraction;
  const sign = decimalCompare(signed, '0') < 0 && /[1-9]/.test(integer + fraction) ? '-' : '';
  let formatter = integerFormatters.get(currency);
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
    integerFormatters.set(currency, formatter);
  }
  const showFraction = fraction && (currency !== 'IDR' || fraction !== '00');
  return `${sign}${symbol}${formatter.format(BigInt(integer))}${showFraction ? decimalSeparator + fraction : ''}`;
}

export function getBudgetBalance(allocated: string, spent: string) {
  const signed = decimalSubtract(allocated, spent);
  const direction = decimalCompare(signed, '0');
  const overspent = direction < 0;
  const amount = decimalAbs(signed);
  const label = overspent
    ? 'Overspent'
    : direction === 0 && Number(allocated) > 0
      ? 'On budget'
      : 'Remaining';
  return { amount, label, overspent };
}

export function getBudgetWarning(allocated: string, spent: string): string | null {
  if (calculateBudgetStatus(allocated, spent) !== 'warning') return null;
  const { label } = getBudgetBalance(allocated, spent);
  return label === 'On budget' ? label : 'Near budget limit';
}

export function getBudgetUsage(allocated: string, spent: string): number | null {
  if (decimalCompare(allocated, '0') <= 0) return null;
  return Number(decimalPercentage(spent, allocated));
}

export function getWholeBudgetPercent(allocated: string, spent: string): number | null {
  if (decimalCompare(allocated, '0') <= 0) return null;
  const [whole, fraction] = decimalPercentage(spent, allocated, 20).split('.');
  const roundsUp = decimalCompare(spent, allocated) > 0 && Number(fraction) > 0;
  return Number(whole) + (roundsUp ? 1 : 0);
}

export function isBudgetNearLimit(category: BudgetOverview): boolean {
  return category.status === 'warning' && decimalCompare(category.balance, '0') > 0;
}

export function getRecurringExcess(
  recurringTotal: string,
  allocated: string,
  currency: Currency
): string | null {
  const excess = decimalSubtract(recurringTotal, allocated);
  return decimalCompare(excess, '0') > 0 ? formatBudgetMoney(excess, currency) : null;
}

export function needsBudgetReview(category: BudgetOverview): boolean {
  return (
    category.status === 'exceeded' || category.isRecurringOverBudget || isBudgetNearLimit(category)
  );
}

export function getBudgetAdvice(categories: BudgetOverview[], currency: Currency) {
  const category = categories
    .filter((item) => item.status === 'exceeded' || isBudgetNearLimit(item))
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === 'exceeded' ? -1 : 1;
      if (Number(a.budget_amount) === 0 || Number(b.budget_amount) === 0) {
        return (
          Number(a.budget_amount) - Number(b.budget_amount) ||
          Number(b.spent_amount) - Number(a.spent_amount)
        );
      }
      return b.percentage_used - a.percentage_used;
    })[0];
  if (!category) return null;
  return {
    categoryName: category.category_name,
    status: category.status === 'exceeded' ? ('exceeded' as const) : ('warning' as const),
    amount: formatBudgetMoney(decimalAbs(category.balance), currency),
    percentageUsed: Math.round(category.percentage_used),
  };
}
