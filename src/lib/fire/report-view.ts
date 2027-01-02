/** Turns the FIRE summary into what the report page shows: headline figures, simulator setup, category groups. */
import type { Currency } from '@/lib/constants/currency';
import type {
  AssetClass,
  FireCategory,
  FireCategoryTag,
  FireProjectionResponse,
  FireSummaryResponse,
  FxRateSource,
} from '@/lib/contracts/fire-analytics';
import { REAL_RETURN_RANGE, TARGET_AGE_RANGE } from '@/lib/contracts/fire-analytics';
import { moneyStringsSummingTo, reportingDecimals, sumDecimals } from '@/lib/finance/money';
import { formatDate, formatPeriodLabel, shortPeriodLabel } from '@/lib/utils/date';
import { formatMoneyString, formatPercentString, formatRateString } from './format';
import {
  projectionHorizon,
  projectPortfolio,
  targetMultiple,
  type ProjectionInputs,
  type ProjectionOptions,
} from '@/lib/finance/fire-projection';
import {
  compareOptions,
  partTimeIncomeRange,
  type ComparisonChoices,
  type PartTimeIncomeRange,
} from '@/lib/finance/fire-options';

const DEFAULT_TARGET_AGE = 50;
const DEFAULT_TARGET_YEARS = 15;

export const ASSET_CLASS_LABELS: Record<AssetClass, string> = {
  cash: 'Cash',
  bond: 'Bonds',
  mutual_fund: 'Mutual funds',
  stock: 'Stocks',
  gold: 'Gold',
  crypto: 'Crypto',
  insurance_cash_value: 'Insurance cash value',
  retirement: 'Retirement',
  other: 'Other',
};

/**
 * Series colours from the ink and accent tokens only: status tokens (success, warning, info)
 * keep their meaning. Every swatch is also named in text beside it.
 */
export const ASSET_CLASS_SWATCHES: Record<AssetClass, string> = {
  cash: 'bg-primary',
  bond: 'bg-primary/70',
  mutual_fund: 'bg-primary/45',
  stock: 'bg-accent',
  gold: 'bg-accent/60',
  crypto: 'bg-accent/35',
  insurance_cash_value: 'bg-primary/30',
  retirement: 'bg-primary/20',
  other: 'bg-ink-muted/25',
};

export const SERIES_SWATCHES = ['bg-primary', 'bg-primary/45', 'bg-accent', 'bg-ink-muted/25'];

export const CATEGORY_TAG_LABELS: Record<FireCategoryTag, string> = {
  fixed: 'Fixed',
  flexible: 'Flexible',
  pass_through: 'Pass-through',
  forced_savings: 'Forced savings',
};

const FX_SOURCE_NOTES: Record<FxRateSource, string | null> = {
  identity: null,
  spot: null,
  previous_month: 'earlier month',
  next_month: 'later month',
  default: 'default rate',
};

export function fxSourceNote(source: FxRateSource | null): string | null {
  return source ? FX_SOURCE_NOTES[source] : null;
}

export function monthLabel(month: string, short = false): string {
  const label = formatPeriodLabel(month);
  return short ? shortPeriodLabel(label) : label;
}

export type KpiTone = 'ink' | 'danger';

export interface FireKpi {
  key: string;
  label: string;
  /** Null when the figure cannot be computed; `hint` then says why. */
  value: string | null;
  hint: string;
  /** A second line, for what the figure rests on. */
  note?: string;
  tone: KpiTone;
}

/** Says how many months the averages cover, and where they start when the range begins earlier. */
export function averagingNote(
  summary: Pick<FireSummaryResponse, 'months_averaged' | 'first_active_month' | 'range'>
): string {
  const { months_averaged: months, first_active_month: first, range } = summary;
  if (months === 0 || first === null) return 'No records in this range';
  const span = `Average of ${months} ${months === 1 ? 'month' : 'months'}`;
  return months < range.months ? `${span}, from ${monthLabel(first)}` : span;
}

export function buildFireKpis(summary: FireSummaryResponse): FireKpi[] {
  const { kpis, currency, settings } = summary;
  const money = (amount: string) => formatMoneyString(amount, currency);
  const isNegative = (value: string | null) => value !== null && value.startsWith('-');
  const efMonths = settings.emergency_fund_months;
  const hasExcess = /[1-9]/.test(kpis.excess_cash_above_ef);
  const spot = summary.fx_rates[0];

  return [
    {
      key: 'savings-rate',
      label: 'True savings rate',
      value: kpis.true_savings_rate_pct && formatPercentString(kpis.true_savings_rate_pct),
      hint:
        kpis.true_savings_rate_pct === null
          ? 'No income in this range'
          : isNegative(kpis.true_savings_rate_pct)
            ? 'Burn was higher than income'
            : 'Forced savings count as saved',
      tone: isNegative(kpis.true_savings_rate_pct) ? 'danger' : 'ink',
    },
    {
      key: 'monthly-burn',
      label: 'True monthly burn',
      value: money(kpis.true_monthly_burn),
      hint: `${money(kpis.annualized_burn)} a year`,
      note: averagingNote(summary),
      tone: 'ink',
    },
    {
      key: 'net-worth',
      label: 'Spot net worth',
      value: money(kpis.net_worth_spot),
      hint: spot
        ? `${spot.base_currency} at ${formatRateString(spot.rate, spot.quote_currency)}`
        : `${money(kpis.invested_plus_gold)} invested`,
      tone: isNegative(kpis.net_worth_spot) ? 'danger' : 'ink',
    },
    {
      key: 'runway',
      label: 'Liquid runway',
      value: kpis.liquid_runway_months && `${Number(kpis.liquid_runway_months).toFixed(1)} months`,
      hint:
        kpis.liquid_runway_months === null
          ? 'No burn in this range'
          : hasExcess
            ? `${money(kpis.excess_cash_above_ef)} above the ${efMonths}-month fund`
            : `Under the ${efMonths}-month emergency fund`,
      tone: 'ink',
    },
    {
      key: 'passive-coverage',
      label: 'Passive coverage',
      value: kpis.passive_coverage_pct && formatPercentString(kpis.passive_coverage_pct),
      hint:
        kpis.passive_coverage_pct === null
          ? 'No burn in this range'
          : `${money(kpis.passive_income_total)} passive income`,
      tone: 'ink',
    },
  ];
}

export interface FireSimulatorModel {
  /** False when there is no burn to size a target on. */
  available: boolean;
  currency: Currency;
  inputs: ProjectionInputs;
  options: ProjectionOptions;
  /** Ages when the birth year puts today below the top of the range, else years from now. */
  targetMode: 'age' | 'years';
  target: { min: number; max: number; value: number };
  partTimeIncome: PartTimeIncomeRange;
  /** Why the target is set in years, when it is. */
  ageNote: 'no_birth_year' | 'past_range' | null;
  canDeployExcess: boolean;
  canRedirect: boolean;
  multiples: { primary: string; conservative: string };
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function buildFireSimulator(summary: FireSummaryResponse): FireSimulatorModel {
  const { kpis, settings, currency, as_of: asOf } = summary;
  const horizonYears = projectionHorizon(asOf, settings.birth_year);
  const age = settings.birth_year === null ? null : Number(asOf.slice(0, 4)) - settings.birth_year;
  const targetMode = age !== null && age < TARGET_AGE_RANGE.max ? 'age' : 'years';
  const rolloffs = summary.installment_rolloffs.flatMap((rolloff) =>
    rolloff.counts_toward_burn && rolloff.monthly_amount !== null
      ? [{ endMonth: rolloff.end_date.slice(0, 7), monthlyAmount: rolloff.monthly_amount }]
      : []
  );

  let target: FireSimulatorModel['target'];
  if (targetMode === 'age' && age !== null) {
    const min = Math.max(TARGET_AGE_RANGE.min, age + 1);
    target = {
      min,
      max: TARGET_AGE_RANGE.max,
      value: clampNumber(settings.target_fire_age ?? DEFAULT_TARGET_AGE, min, TARGET_AGE_RANGE.max),
    };
  } else {
    target = { min: 1, max: horizonYears, value: Math.min(DEFAULT_TARGET_YEARS, horizonYears) };
  }

  const realReturn = clampNumber(
    Number(settings.default_real_return_pct),
    REAL_RETURN_RANGE.min,
    REAL_RETURN_RANGE.max
  );

  return {
    available: /[1-9]/.test(kpis.annualized_burn) && !kpis.annualized_burn.startsWith('-'),
    currency,
    inputs: {
      asOf,
      birthYear: settings.birth_year,
      decimals: reportingDecimals(currency),
      startingPortfolio: kpis.invested_plus_gold,
      excessCash: kpis.excess_cash_above_ef,
      annualContribution: kpis.investable_contribution,
      annualBurn: kpis.annualized_burn,
      primarySwrPct: settings.primary_swr_pct,
      conservativeSwrPct: settings.conservative_swr_pct,
      rolloffs,
      horizonYears,
    },
    options: {
      realReturnPct: realReturn.toFixed(1),
      deployExcessCash: false,
      redirectRolloffs: false,
      annualTrim: '0',
    },
    targetMode,
    target,
    partTimeIncome: partTimeIncomeRange(kpis.annualized_burn),
    ageNote: age === null ? 'no_birth_year' : targetMode === 'years' ? 'past_range' : null,
    canDeployExcess: /[1-9]/.test(kpis.excess_cash_above_ef),
    canRedirect: rolloffs.length > 0,
    multiples: {
      primary: targetMultiple(settings.primary_swr_pct),
      conservative: targetMultiple(settings.conservative_swr_pct),
    },
  };
}

export function buildFireProjection(
  summary: FireSummaryResponse,
  options: ProjectionOptions,
  choices: Partial<ComparisonChoices> = {}
): FireProjectionResponse {
  const { inputs, multiples, target, targetMode, partTimeIncome } = buildFireSimulator(summary);
  const projection = projectPortfolio(inputs, options);
  const startAge = projection.years[0]?.age ?? 0;
  const comparison = compareOptions(inputs, options, projection, {
    stopWorkIndex:
      choices.stopWorkIndex ?? (targetMode === 'age' ? target.value - startAge : target.value),
    partTimeIncome: choices.partTimeIncome ?? partTimeIncome.value,
    withdrawal: choices.withdrawal ?? 'primary',
  });
  return {
    range: summary.range,
    as_of: summary.as_of,
    currency: summary.currency,
    options: {
      real_return_pct: options.realReturnPct,
      deploy_excess_cash: options.deployExcessCash,
      redirect_rolloffs: options.redirectRolloffs,
      annual_trim: options.annualTrim,
    },
    starting_portfolio: inputs.startingPortfolio,
    target_multiples: multiples,
    years: projection.years.map((year) => ({
      index: year.index,
      year: year.year,
      age: year.age,
      contribution: year.contribution,
      portfolio: year.portfolio,
      target_primary: year.targetPrimary,
      target_conservative: year.targetConservative,
      gap_to_primary: year.gapPrimary,
    })),
    reaches_primary_index: projection.reachesPrimary?.index ?? null,
    reaches_conservative_index: projection.reachesConservative?.index ?? null,
    comparison: {
      stop_work_index: comparison.stopWorkIndex,
      part_time_income: comparison.partTimeIncome,
      withdrawal: comparison.withdrawal,
      keep_saving: comparison.keepSaving,
      stop_saving: comparison.stopSaving,
      part_time: comparison.partTime,
    },
  };
}

export interface FireCategoryRow extends FireCategory {
  /** Bar length in percent of the longest bar among burn categories, and among all of them. */
  share: number;
  shareAll: number;
}

export interface FireCategoryGroups {
  fixed: FireCategoryRow[];
  flexible: FireCategoryRow[];
  /** Pass-through and forced savings: in gross expense, outside net burn. */
  outsideBurn: FireCategoryRow[];
  /** Monthly averages per group. Together they equal the monthly burn. */
  subtotals: { fixed: string; flexible: string };
}

export function groupFireCategories(
  summary: Pick<FireSummaryResponse, 'categories' | 'currency' | 'kpis' | 'months_averaged'>
): FireCategoryGroups {
  const { categories, currency } = summary;
  const inBurn = (category: FireCategory) =>
    category.tag === 'fixed' || category.tag === 'flexible';
  const longest = (rows: readonly FireCategory[]) =>
    Math.max(0, ...rows.map((row) => Number(row.monthly_average)));
  const maxBurn = longest(categories.filter(inBurn));
  const maxAll = longest(categories);
  const percentOf = (amount: string, max: number) =>
    max > 0 ? Math.min(Math.max((Number(amount) / max) * 100, 0), 100) : 0;
  const rows = categories.map((category) => ({
    ...category,
    share: percentOf(category.monthly_average, maxBurn),
    shareAll: percentOf(category.monthly_average, maxAll),
  }));

  const fixed = rows.filter((row) => row.tag === 'fixed');
  const flexible = rows.filter((row) => row.tag === 'flexible');
  // Rounded once from range totals: adding up rounded category averages drifts by a few units
  const average = (group: readonly FireCategory[]) =>
    sumDecimals(group.map((row) => row.total)).dividedBy(Math.max(summary.months_averaged, 1));
  const [fixedSubtotal, flexibleSubtotal] = moneyStringsSummingTo(
    [average(fixed), average(flexible)],
    summary.kpis.true_monthly_burn,
    currency
  );

  return {
    fixed,
    flexible,
    outsideBurn: rows.filter((row) => !inBurn(row)),
    subtotals: { fixed: fixedSubtotal!, flexible: flexibleSubtotal! },
  };
}

export function hasCashflow(summary: Pick<FireSummaryResponse, 'monthly'>): boolean {
  return summary.monthly.some((row) => /[1-9]/.test(row.income) || /[1-9]/.test(row.gross_expense));
}

/** A YYYY-MM-DD day through the app's shared short date format. */
export function dayLabel(isoDate: string): string {
  // Noon UTC is the same calendar day in every zone the server could run in
  return formatDate(new Date(`${isoDate}T12:00:00Z`), 'short');
}
