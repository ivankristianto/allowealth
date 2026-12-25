import {
  decimalAverage,
  decimalCompare,
  decimalMultiply,
  decimalPercentage,
  decimalRound,
  decimalSubtract,
  decimalSum,
} from '@/lib/utils/decimal';

const MONTHS_PER_SIDE = 3;
const RISE_FACTOR = '1.1';
const WHOLE_UNITS_FROM = '1000';

export interface CategoryMonthSpending {
  id: string;
  name: string;
  icon: string;
  color: string;
  month: string;
  value: string;
}

export interface CreepingCategory {
  id: string;
  name: string;
  icon: string;
  color: string;
  months: { month: string; value: string }[];
  earlierAverage: string;
  recentAverage: string;
  extraPerMonth: string;
  risePercent: string;
}

export interface CreepingUp {
  earlierMonths: string[];
  recentMonths: string[];
  categories: CreepingCategory[];
}

export function lastFullMonths(today: { year: number; month: number }): string[] {
  const count = MONTHS_PER_SIDE * 2;
  return Array.from({ length: count }, (_, index) =>
    new Date(Date.UTC(today.year, today.month - 1 - count + index, 1)).toISOString().slice(0, 7)
  );
}

function monthlyAverage(values: string[]): string {
  const average = decimalAverage(values);
  return decimalCompare(average, WHOLE_UNITS_FROM) >= 0 ? decimalRound(average, 0) : average;
}

function isCreepingUp(earlier: string[], recent: string[]): boolean {
  const earlierTotal = decimalSum(earlier);
  return (
    decimalCompare(earlierTotal, '0') > 0 &&
    decimalCompare(decimalSum(recent), decimalMultiply(earlierTotal, RISE_FACTOR)) > 0 &&
    recent.every(
      (value) => decimalCompare(decimalMultiply(value, MONTHS_PER_SIDE), earlierTotal) > 0
    )
  );
}

export function findCreepingUp(rows: CategoryMonthSpending[], months: string[]): CreepingUp {
  const byCategory = Map.groupBy(rows, ({ id }) => id);
  const categories: CreepingCategory[] = [];
  for (const [id, [first, ...others]] of byCategory) {
    const values = new Map([first, ...others].map(({ month, value }) => [month, value]));
    const spent = months.map((month) => values.get(month) ?? '0');
    const earlier = spent.slice(0, MONTHS_PER_SIDE);
    const recent = spent.slice(MONTHS_PER_SIDE);
    if (!isCreepingUp(earlier, recent)) continue;

    const earlierTotal = decimalSum(earlier);
    const earlierAverage = monthlyAverage(earlier);
    const recentAverage = monthlyAverage(recent);
    categories.push({
      id,
      name: first.name,
      icon: first.icon,
      color: first.color,
      months: months.map((month, index) => ({ month, value: spent[index] })),
      earlierAverage,
      recentAverage,
      extraPerMonth: decimalSubtract(recentAverage, earlierAverage),
      risePercent: decimalPercentage(
        decimalSubtract(decimalSum(recent), earlierTotal),
        earlierTotal,
        0
      ),
    });
  }
  return {
    earlierMonths: months.slice(0, MONTHS_PER_SIDE),
    recentMonths: months.slice(MONTHS_PER_SIDE),
    categories: categories.sort(
      (left, right) =>
        decimalCompare(right.extraPerMonth, left.extraPerMonth) ||
        left.name.localeCompare(right.name)
    ),
  };
}
