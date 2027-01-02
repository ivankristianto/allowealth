/**
 * Scheduled passive income against recurring expenses for /recurring/forecast. Server only:
 * the money math runs in decimal.js and the page renders the strings it returns.
 */
import type Decimal from 'decimal.js';
import type { Currency } from '@/lib/constants/currency';
import type { InstrumentGroup, ScheduleMonthRange } from '@/lib/contracts/schedule';
import {
  FinanceDecimal,
  ZERO,
  moneyString,
  percentOf,
  percentString,
  toDecimal,
} from '@/lib/finance/money';
import { addMonths } from '@/lib/finance/months';

export type CoverageView = 'all' | 'bills';
export type CoveragePhase = 'look_back' | 'current' | 'forward';

export const COVERAGE_LOOK_BACK_MONTHS = 3;
export const COVERAGE_FORWARD_MONTHS = 12;

export function parseCoverageView(value: string | null): CoverageView {
  return value === 'bills' ? 'bills' : 'all';
}

/** The first month the page asks the schedule for: the look back before the current month. */
export function coverageRangeStart(currentMonth: string): string {
  return addMonths(currentMonth, -COVERAGE_LOOK_BACK_MONTHS);
}

export interface CoverageMonth {
  month: string;
  phase: CoveragePhase;
  /** A closed month: its income is what was received, not the schedule. */
  received: boolean;
  income: string;
  bills: string;
  installments: string;
  /** Bills plus installments, or bills alone in the bills view. */
  expenses: string;
  /** Income minus expenses. */
  gap: string;
  /** Whole percent, rounded down; null when no expense is due that month. */
  coverage_pct: string | null;
  /** Gap added up from the current month; null in the look back. */
  running: string | null;
}

export interface PassiveCoverage {
  currency: Currency;
  view: CoverageView;
  current_month: string;
  months: CoverageMonth[];
  groups: Array<{ instrument_group: InstrumentGroup; months: string[]; total: string }>;
  /** The current month and the eleven after it. */
  summary: {
    income: string;
    bills: string;
    installments: string;
    expenses: string;
    gap: string;
    /** One decimal, rounded down; null when nothing is due. */
    coverage_pct: string | null;
    /** First month whose income meets a non-zero expense total. */
    first_covered_month: string | null;
    average_monthly_spending: string | null;
    /** Income against twelve months of average total spending, one decimal. */
    spending_coverage_pct: string | null;
  };
  has_holdings: boolean;
  future_fx: ScheduleMonthRange['future_fx'];
  missing_fx: Currency[];
}

/** Rounded down, so a month short by a little never reads as 100%. */
function percentDown(part: Decimal, total: Decimal, decimals: number): string | null {
  const percent = percentOf(part, total);
  if (percent === null) return null;
  return percentString(percent.toDecimalPlaces(decimals, FinanceDecimal.ROUND_DOWN), decimals);
}

export function buildPassiveCoverage(
  range: ScheduleMonthRange,
  options: { view: CoverageView; averageMonthlySpending: string | null }
): PassiveCoverage {
  const { currency, current_month: current } = range;
  const forward = new Set(
    Array.from({ length: COVERAGE_FORWARD_MONTHS }, (_, offset) => addMonths(current, offset))
  );
  let running = ZERO;
  let income = ZERO;
  let expenses = ZERO;
  let billsTotal = ZERO;
  let installmentsTotal = ZERO;
  let firstCovered: string | null = null;

  const months: CoverageMonth[] = range.months.map((month, index) => {
    const monthIncome = toDecimal(range.income.totals[index] ?? '0');
    const bills = toDecimal(range.expenses.bills[index] ?? '0');
    const installments = toDecimal(range.expenses.installments[index] ?? '0');
    const monthExpenses = options.view === 'bills' ? bills : bills.plus(installments);
    const gap = monthIncome.minus(monthExpenses);
    const phase: CoveragePhase =
      month < current ? 'look_back' : month === current ? 'current' : 'forward';
    const counted = forward.has(month);
    if (counted) {
      running = running.plus(gap);
      income = income.plus(monthIncome);
      expenses = expenses.plus(monthExpenses);
      billsTotal = billsTotal.plus(bills);
      installmentsTotal = installmentsTotal.plus(installments);
      if (firstCovered === null && monthExpenses.gt(0) && monthIncome.gte(monthExpenses)) {
        firstCovered = month;
      }
    }
    return {
      month,
      phase,
      received: range.closed[index] ?? false,
      income: moneyString(monthIncome, currency),
      bills: moneyString(bills, currency),
      installments: moneyString(installments, currency),
      expenses: moneyString(monthExpenses, currency),
      gap: moneyString(gap, currency),
      coverage_pct: percentDown(monthIncome, monthExpenses, 0),
      running: counted ? moneyString(running, currency) : null,
    };
  });

  const average = options.averageMonthlySpending;
  const yearOfSpending = average === null ? null : toDecimal(average).times(forward.size);
  return {
    currency,
    view: options.view,
    current_month: current,
    months,
    groups: range.income.groups.map((group) => ({
      ...group,
      total: moneyString(
        group.months.reduce(
          (sum, amount, index) =>
            forward.has(range.months[index]!) ? sum.plus(toDecimal(amount)) : sum,
          ZERO
        ),
        currency
      ),
    })),
    summary: {
      income: moneyString(income, currency),
      bills: moneyString(billsTotal, currency),
      installments: moneyString(installmentsTotal, currency),
      expenses: moneyString(expenses, currency),
      gap: moneyString(income.minus(expenses), currency),
      coverage_pct: percentDown(income, expenses, 1),
      first_covered_month: firstCovered,
      average_monthly_spending: average,
      spending_coverage_pct:
        yearOfSpending === null ? null : percentDown(income, yearOfSpending, 1),
    },
    has_holdings: range.has_holdings,
    future_fx: range.future_fx,
    missing_fx: range.missing_fx,
  };
}
