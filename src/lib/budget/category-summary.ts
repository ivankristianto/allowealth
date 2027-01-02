import type { Currency } from '@/lib/constants/currency';
import { getBudgetStatus, type BudgetUsageStatus } from '@/lib/utils/budget';
import { decimalAbs, decimalCompare } from '@/lib/utils/decimal';
import { formatBudgetMoney, formatBudgetPercent, getBudgetBalance, getBudgetUsage } from './ledger';

export interface CategorySummary {
  amount?: string;
  words: string;
  detail: string;
  status: BudgetUsageStatus | null;
  bar: { percent: number; label: string; limitAt?: number } | null;
}

interface CategoryFigures {
  type: 'income' | 'expense';
  spent: string;
  budgetLimit?: string | null;
  currency: Currency;
}

export function summarizeCategory({
  type,
  spent,
  budgetLimit,
  currency,
}: CategoryFigures): CategorySummary {
  const money = (value: string) => formatBudgetMoney(value, currency);
  const direction = decimalCompare(spent, '0');
  if (type === 'income') {
    return { amount: money(spent), words: '', detail: 'Total income', status: null, bar: null };
  }

  const isRefund = direction < 0;
  const refunded = money(decimalAbs(spent));
  const total = {
    ...(direction !== 0 && { amount: isRefund ? refunded : money(spent) }),
    words: direction === 0 ? 'Nothing spent' : isRefund ? 'refunded' : 'spent',
    status: null,
    bar: null,
  };
  if (budgetLimit == null || decimalCompare(budgetLimit, '0') < 0) {
    return { ...total, detail: 'No budget to compare with' };
  }

  const budget = money(budgetLimit);
  const usage = getBudgetUsage(budgetLimit, spent);
  if (usage === null) {
    return direction > 0
      ? { ...total, words: 'over', detail: `Spent on a budget of ${budget}`, status: 'danger' }
      : { ...total, detail: `Budget of ${budget}` };
  }

  const balance = getBudgetBalance(budgetLimit, spent);
  const used = `${formatBudgetPercent(usage)} used`;
  if (balance.overspent) {
    return {
      amount: money(balance.amount),
      words: 'over',
      detail: `${money(spent)} spent of ${budget}`,
      status: 'danger',
      bar: { percent: 100, label: used, limitAt: 10000 / usage },
    };
  }
  if (balance.label === 'On budget') {
    return {
      words: 'On budget',
      detail: `All of ${budget} spent`,
      status: 'warning',
      bar: { percent: 100, label: used },
    };
  }
  if (direction === 0) {
    return {
      amount: budget,
      words: 'left',
      detail: 'Nothing spent',
      status: 'ok',
      bar: { percent: 0, label: used },
    };
  }
  const { status } = getBudgetStatus(usage);
  return {
    amount: money(balance.amount),
    words: 'left',
    detail: isRefund
      ? `${refunded} refunded on a budget of ${budget}`
      : `${money(spent)} spent of ${budget}`,
    status: status === 'danger' ? 'warning' : status,
    bar: {
      percent: Math.max(usage, 0),
      label: isRefund ? 'Nothing used' : status === 'ok' ? used : `${used}, near limit`,
    },
  };
}

export function daysToGo(period: string, todayIso: string): number | null {
  if (period !== todayIso.slice(0, 7)) return null;
  const [year, month, day] = todayIso.split('-').map(Number);
  return new Date(Date.UTC(year!, month!, 0)).getUTCDate() - day!;
}
