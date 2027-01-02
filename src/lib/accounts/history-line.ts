import Decimal from 'decimal.js';
import type { Currency } from '@/lib/constants/currency';
import { showsAsZero } from '@/lib/formatting/currency-core';
import { formatCurrency } from '@/lib/formatting/currency';
import { addMonths } from '@/lib/finance/months';
import { monthKey, type CalendarMonth } from './balance-history';

export interface MonthEndBalances {
  lastMonth: CalendarMonth;
  values: string[];
}

export interface HistoryLineView {
  points: string;
  end: { x: number; y: number };
  isUp: boolean;
  text: string;
  change: string;
  firstMonth: string;
  lastMonth: string;
}

export const LINE_BOX = { width: 72, height: 22, inset: { x: 2, y: 3 } } as const;
const MIN_POINTS = 2;

const MONTH_YEAR = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const shortMonthYear = (month: string) => MONTH_YEAR.format(new Date(`${month}-01T00:00:00Z`));
const rounded = (value: number) => Math.round(value * 10) / 10;

function plot(values: number[]): Array<{ x: number; y: number }> {
  const { width, height, inset } = LINE_BOX;
  const lowest = Math.min(...values);
  const range = Math.max(...values) - lowest;
  const plotHeight = height - 2 * inset.y;
  const step = (width - 2 * inset.x) / (values.length - 1);
  return values.map((value, index) => ({
    x: rounded(inset.x + index * step),
    y:
      range === 0
        ? height / 2
        : rounded(height - inset.y - ((value - lowest) / range) * plotHeight),
  }));
}

function wording(change: Decimal, currency: Currency, isDebt: boolean, span: string) {
  if (change.isZero()) return { text: `no change in ${span}`, change: 'No change' };
  const isUp = change.isPositive();
  const amount = formatCurrency(change.abs().toString(), currency, { trimZeroFraction: true });
  const shown = showsAsZero(amount) ? 'slightly' : amount;
  if (isDebt) {
    const comparison = isUp ? 'less' : 'more';
    return {
      text: `owes ${shown} ${comparison} than ${span} ago`,
      change: `Owes ${shown} ${comparison}`,
    };
  }
  return {
    text: `${isUp ? 'up' : 'down'} ${shown} in ${span}`,
    change: `${isUp ? '▲' : '▼'} ${shown}`,
  };
}

export function historyLineView(
  balances: MonthEndBalances | undefined,
  account: { currency: Currency; account_class: string }
): HistoryLineView | null {
  if (!balances || balances.values.length < MIN_POINTS) return null;
  const isDebt = account.account_class === 'debt';
  const sign = isDebt ? -1 : 1;
  const { values } = balances;
  const first = new Decimal(values[0]!).times(sign);
  const change = new Decimal(values.at(-1)!).times(sign).minus(first);
  const points = plot(values.map((value) => Number(value) * sign));
  const last = monthKey(balances.lastMonth);
  const words = wording(change, account.currency, isDebt, `${values.length} months`);
  const percent =
    isDebt || change.isZero() || !first.isPositive() || first.isZero()
      ? ''
      : ` (${change.abs().div(first).times(100).toFixed(1)}%)`;
  return {
    points: points.map(({ x, y }) => `${x},${y}`).join(' '),
    end: points.at(-1)!,
    isUp: change.greaterThan(0),
    text: words.text,
    change: `${words.change}${percent}`,
    firstMonth: shortMonthYear(addMonths(last, 1 - values.length)),
    lastMonth: shortMonthYear(last),
  };
}
