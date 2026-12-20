import type Decimal from 'decimal.js';
import type { Currency } from '@/lib/constants/currency';
import type { CategoryIntent } from '@/lib/enums';
import type {
  FireCategory,
  FireCategoryTag,
  FireKpis,
  FireSettings,
  MonthlySummaryRow,
  MonthlySummaryTotals,
} from '@/lib/contracts/fire-analytics';
import { applyRate, type ResolvedRate } from './fx';
import {
  ZERO,
  moneyString,
  percentOf,
  percentString,
  reportedRateString,
  roundMoney,
  storedAmountString,
  toDecimal,
} from './money';

/** Income or expense summed for one month, currency and category. Transfers never appear here. */
export interface CashflowTotal {
  month: string;
  type: 'income' | 'expense';
  currency: Currency;
  category_id: string | null;
  category_name: string | null;
  intent: CategoryIntent | null;
  income_source_type: 'active' | 'passive' | 'other' | null;
  total: string;
}

/** Rate that turns `currency` into the reporting currency for `month`; null when unknown. */
export type MonthlyRateLookup = (currency: Currency, month: string) => ResolvedRate | null;

export interface CashflowSummary {
  /** First month in the range with any income or expense row; null for an empty range. */
  first_active_month: string | null;
  /** Months from `first_active_month` to the end of the range. Averages divide by this. */
  months_averaged: number;
  months: MonthlySummaryRow[];
  totals: MonthlySummaryTotals;
  categories: FireCategory[];
  missing_fx: Currency[];
}

interface MonthBuckets {
  income: Decimal;
  passive_income: Decimal;
  gross_expense: Decimal;
  pass_through: Decimal;
  forced_savings: Decimal;
}

const FIRE_TAG_BY_INTENT: Record<CategoryIntent, FireCategoryTag> = {
  consumption: 'flexible',
  fixed_obligation: 'fixed',
  pass_through: 'pass_through',
  forced_savings: 'forced_savings',
};

function emptyBuckets(): MonthBuckets {
  return {
    income: ZERO,
    passive_income: ZERO,
    gross_expense: ZERO,
    pass_through: ZERO,
    forced_savings: ZERO,
  };
}

function savingsRate(income: Decimal, netBurn: Decimal): string | null {
  const rate = percentOf(income.minus(netBurn), income);
  return rate === null ? null : percentString(rate);
}

/**
 * Grouped income and expense totals as monthly burn in `reportCurrency`. Each monthly figure
 * is rounded once and totals sum the rounded rows. Intent rules: ADR 016, cash-flow semantics.
 */
export function summarizeCashflow(input: {
  rows: readonly CashflowTotal[];
  months: readonly string[];
  reportCurrency: Currency;
  secondaryCurrency: Currency | null;
  rateFor: MonthlyRateLookup;
}): CashflowSummary {
  const { rows, months, reportCurrency, secondaryCurrency, rateFor } = input;
  const buckets = new Map<string, MonthBuckets>(months.map((month) => [month, emptyBuckets()]));
  const native = new Map<string, Map<Currency, { income: Decimal; gross_expense: Decimal }>>();
  const categories = new Map<
    string,
    { category_id: string | null; name: string; intent: CategoryIntent; total: Decimal }
  >();
  const missing = new Set<Currency>();
  let firstActiveMonth: string | null = null;

  for (const row of rows) {
    const month = buckets.get(row.month);
    if (!month) continue;
    if (firstActiveMonth === null || row.month < firstActiveMonth) firstActiveMonth = row.month;
    const amount = toDecimal(row.total);
    const intent: CategoryIntent = row.intent ?? 'consumption';

    const monthNative = native.get(row.month) ?? new Map();
    native.set(row.month, monthNative);
    const nativeTotals = monthNative.get(row.currency) ?? { income: ZERO, gross_expense: ZERO };
    monthNative.set(row.currency, nativeTotals);
    // Pass-through income is money coming back, so it is not income here or in the headline
    if (row.type === 'expense')
      nativeTotals.gross_expense = nativeTotals.gross_expense.plus(amount);
    else if (intent !== 'pass_through') nativeTotals.income = nativeTotals.income.plus(amount);

    const rate = rateFor(row.currency, row.month);
    if (rate === null) {
      missing.add(row.currency);
      continue;
    }
    const converted = applyRate(amount, rate);

    if (row.type === 'income') {
      if (intent === 'pass_through') continue;
      month.income = month.income.plus(converted);
      if (row.income_source_type === 'passive') {
        month.passive_income = month.passive_income.plus(converted);
      }
      continue;
    }

    month.gross_expense = month.gross_expense.plus(converted);
    if (intent === 'pass_through') month.pass_through = month.pass_through.plus(converted);
    if (intent === 'forced_savings') month.forced_savings = month.forced_savings.plus(converted);

    const key = row.category_id ?? '';
    const category = categories.get(key) ?? {
      category_id: row.category_id,
      name: row.category_name ?? 'Uncategorized',
      intent,
      total: ZERO,
    };
    category.total = category.total.plus(converted);
    categories.set(key, category);
  }

  const totals = emptyBuckets();
  let totalNetBurn = ZERO;
  const monthRows: MonthlySummaryRow[] = months.map((monthKey) => {
    const month = buckets.get(monthKey)!;
    const income = roundMoney(month.income, reportCurrency);
    const passiveIncome = roundMoney(month.passive_income, reportCurrency);
    const grossExpense = roundMoney(month.gross_expense, reportCurrency);
    const passThrough = roundMoney(month.pass_through, reportCurrency);
    const forcedSavings = roundMoney(month.forced_savings, reportCurrency);
    const netBurn = grossExpense.minus(passThrough).minus(forcedSavings);

    totals.income = totals.income.plus(income);
    totals.passive_income = totals.passive_income.plus(passiveIncome);
    totals.gross_expense = totals.gross_expense.plus(grossExpense);
    totals.pass_through = totals.pass_through.plus(passThrough);
    totals.forced_savings = totals.forced_savings.plus(forcedSavings);
    totalNetBurn = totalNetBurn.plus(netBurn);

    const secondaryRate = secondaryCurrency ? rateFor(secondaryCurrency, monthKey) : null;
    const monthNative = native.get(monthKey);

    return {
      month: monthKey,
      fx_rate: secondaryRate ? reportedRateString(secondaryRate.rate) : null,
      fx_rate_source: secondaryRate ? secondaryRate.source : null,
      income: moneyString(income, reportCurrency),
      passive_income: moneyString(passiveIncome, reportCurrency),
      gross_expense: moneyString(grossExpense, reportCurrency),
      pass_through: moneyString(passThrough, reportCurrency),
      forced_savings: moneyString(forcedSavings, reportCurrency),
      net_burn: moneyString(netBurn, reportCurrency),
      savings_rate_pct: savingsRate(income, netBurn),
      by_currency: monthNative
        ? [...monthNative.entries()]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([currency, amounts]) => ({
              currency,
              income: storedAmountString(amounts.income),
              gross_expense: storedAmountString(amounts.gross_expense),
            }))
        : [],
    };
  });

  // Months before the first record are not months of zero spending, so they stay out of the
  // divisor. A quiet month after it is real and stays in.
  const monthsAveraged =
    firstActiveMonth === null ? 0 : months.filter((month) => month >= firstActiveMonth!).length;
  const monthCount = Math.max(monthsAveraged, 1);
  const categoryRows: FireCategory[] = [...categories.values()]
    .sort((a, b) => b.total.comparedTo(a.total) || a.name.localeCompare(b.name))
    .map((category) => {
      const share = percentOf(category.total, totals.gross_expense);
      return {
        category_id: category.category_id,
        name: category.name,
        intent: category.intent,
        tag: FIRE_TAG_BY_INTENT[category.intent],
        total: moneyString(category.total, reportCurrency),
        monthly_average: moneyString(category.total.dividedBy(monthCount), reportCurrency),
        pct_of_gross_expense: share === null ? null : percentString(share),
      };
    });

  return {
    first_active_month: firstActiveMonth,
    months_averaged: monthsAveraged,
    months: monthRows,
    totals: {
      income: moneyString(totals.income, reportCurrency),
      passive_income: moneyString(totals.passive_income, reportCurrency),
      gross_expense: moneyString(totals.gross_expense, reportCurrency),
      pass_through: moneyString(totals.pass_through, reportCurrency),
      forced_savings: moneyString(totals.forced_savings, reportCurrency),
      net_burn: moneyString(totalNetBurn, reportCurrency),
      savings_rate_pct: savingsRate(totals.income, totalNetBurn),
    },
    categories: categoryRows,
    missing_fx: [...missing].sort(),
  };
}

/** FIRE headline figures from range totals and current balances, all in `currency`. */
export function computeFireKpis(input: {
  totals: MonthlySummaryTotals;
  monthCount: number;
  currency: Currency;
  netWorth: string;
  investable: string;
  liquidCash: string;
  settings: FireSettings;
}): FireKpis {
  const { totals, currency, settings } = input;
  const monthCount = Math.max(input.monthCount, 1);
  const income = toDecimal(totals.income);
  const netBurn = toDecimal(totals.net_burn);
  const passiveIncome = toDecimal(totals.passive_income);
  const liquidCash = toDecimal(input.liquidCash);

  const monthlyBurn = netBurn.dividedBy(monthCount);
  const annualizedBurn = monthlyBurn.times(12);
  const annualSurplus = income.dividedBy(monthCount).minus(monthlyBurn).times(12);
  const yearlyForcedSavings = toDecimal(totals.forced_savings).dividedBy(monthCount).times(12);
  const emergencyFundTarget = monthlyBurn.times(settings.emergency_fund_months);
  const excessCash = liquidCash.minus(emergencyFundTarget);
  const passiveCoverage = percentOf(passiveIncome, netBurn);
  const fireNumber = (withdrawalRatePct: string) =>
    annualizedBurn.times(100).dividedBy(toDecimal(withdrawalRatePct));

  return {
    true_savings_rate_pct: totals.savings_rate_pct,
    true_monthly_burn: moneyString(monthlyBurn, currency),
    annualized_burn: moneyString(annualizedBurn, currency),
    annual_surplus: moneyString(annualSurplus, currency),
    investable_contribution: moneyString(annualSurplus.minus(yearlyForcedSavings), currency),
    net_worth_spot: moneyString(input.netWorth, currency),
    invested_plus_gold: moneyString(input.investable, currency),
    liquid_cash: moneyString(liquidCash, currency),
    liquid_runway_months: monthlyBurn.isZero()
      ? null
      : percentString(liquidCash.dividedBy(monthlyBurn), 1),
    emergency_fund_target: moneyString(emergencyFundTarget, currency),
    excess_cash_above_ef: moneyString(excessCash.isNegative() ? ZERO : excessCash, currency),
    passive_income_total: moneyString(passiveIncome, currency),
    passive_coverage_pct: passiveCoverage === null ? null : percentString(passiveCoverage),
    fire_number_primary: moneyString(fireNumber(settings.primary_swr_pct), currency),
    fire_number_conservative: moneyString(fireNumber(settings.conservative_swr_pct), currency),
  };
}
