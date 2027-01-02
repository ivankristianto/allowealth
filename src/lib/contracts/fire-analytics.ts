/**
 * Request and response contract for exchange rates, analytics and the FIRE report, shared by
 * REST, MCP and pages. No server imports. Wire format: ADR 016, Decimals and Wire format.
 */
import {
  array,
  boolean,
  check,
  forward,
  integer,
  literal,
  maxLength,
  maxValue,
  minLength,
  minValue,
  nullable,
  number,
  object,
  optional,
  picklist,
  pipe,
  regex,
  string,
  union,
  type InferInput,
  type InferOutput,
} from 'valibot';
import { AVAILABLE_CURRENCIES } from '@/lib/constants/currency';
import { CATEGORY_INTENTS } from '@/lib/enums';
import { REAL_RETURN_RANGE, TARGET_AGE_RANGE } from '@/lib/fire/plan-limits';
import {
  TARGET_MIX_CLASSES,
  TARGET_MIX_TOTAL_MESSAGE,
  TARGET_SHARE_MESSAGE,
  targetMixTotal,
} from '@/lib/fire/target-mix';
import { nonNegativeAmountSchema, positiveAmountSchema } from '@/lib/validation/amount';

export const currencySchema = picklist(AVAILABLE_CURRENCIES);

export const monthSchema = pipe(
  string(),
  regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Month must be YYYY-MM')
);

function isCalendarDate(value: string): boolean {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export const isoDateSchema = pipe(
  string(),
  regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'),
  check(isCalendarDate, 'Date must be a real calendar date')
);

/** A signed decimal in plain notation, e.g. "-1250000" or "12.50". */
export const decimalStringSchema = pipe(
  string(),
  regex(/^-?\d+(\.\d+)?$/, 'Must be a decimal string')
);

export const FX_RATE_PATTERN = /^\d{1,12}(\.\d{1,6})?$/;

/** Quote units per 1 base unit: positive, up to 6 decimals. */
export const fxRateSchema = pipe(
  string(),
  regex(FX_RATE_PATTERN, 'Rate must be a positive number with up to 6 decimal places'),
  check((value) => /[1-9]/.test(value), 'Rate must be greater than 0')
);

export const DEFAULT_FX_RATE_PATTERN = /^\d{1,12}(\.\d{1,18})?$/;

/**
 * The workspace fallback rate. 18 decimals, because a strong primary currency needs them:
 * IDR to USD is about 0.0000630909912327, which 6 decimals would cut to 2 digits.
 */
export const defaultFxRateSchema = pipe(
  string(),
  regex(DEFAULT_FX_RATE_PATTERN, 'Rate must be a positive number with up to 18 decimal places'),
  check((value) => /[1-9]/.test(value), 'Rate must be greater than 0')
);

/** A rate a response reports. An inverted pair needs more than 6 decimals to keep its digits. */
export const reportedFxRateSchema = pipe(
  string(),
  regex(/^\d{1,12}(\.\d{1,24})?$/, 'Rate must be a plain positive decimal'),
  check((value) => /[1-9]/.test(value), 'Rate must be greater than 0')
);

export const fxRateSourceSchema = picklist([
  'identity',
  'spot',
  'previous_month',
  'next_month',
  'default',
]);
export type FxRateSource = InferOutput<typeof fxRateSourceSchema>;

export const ASSET_CLASSES = [
  'cash',
  'bond',
  'mutual_fund',
  'stock',
  'gold',
  'crypto',
  'insurance_cash_value',
  'retirement',
  'other',
] as const;
export const assetClassSchema = picklist(ASSET_CLASSES);
export type AssetClass = InferOutput<typeof assetClassSchema>;

/** Asset classes that count as investable net worth (the FIRE portfolio). */
export const INVESTABLE_ASSET_CLASSES: readonly AssetClass[] = [
  'bond',
  'mutual_fund',
  'stock',
  'gold',
];

export const categoryIntentSchema = picklist(CATEGORY_INTENTS);

export const dateRangeSchema = object({
  start_date: isoDateSchema,
  end_date: isoDateSchema,
  /** Calendar months the range touches, both ends included. */
  months: pipe(number(), integer(), minValue(1)),
});
export type DateRange = InferOutput<typeof dateRangeSchema>;

const MAX_RANGE_MONTHS = 120;

interface RangeInput {
  start_date?: string | undefined;
  end_date?: string | undefined;
}

function rangeIsOrdered(input: RangeInput): boolean {
  return !input.start_date || !input.end_date || input.start_date <= input.end_date;
}

function rangeIsComplete(input: RangeInput): boolean {
  return (input.start_date === undefined) === (input.end_date === undefined);
}

function rangeIsBounded(input: RangeInput): boolean {
  if (!input.start_date || !input.end_date) return true;
  const [startYear, startMonth] = input.start_date.split('-').map(Number) as [number, number];
  const [endYear, endMonth] = input.end_date.split('-').map(Number) as [number, number];
  return (endYear - startYear) * 12 + (endMonth - startMonth) + 1 <= MAX_RANGE_MONTHS;
}

export const exchangeRateSchema = object({
  id: string(),
  base_currency: currencySchema,
  quote_currency: currencySchema,
  month: monthSchema,
  /** Quote units per 1 base unit. USD → IDR at 16250 means 1 USD = 16250 IDR. */
  rate: fxRateSchema,
  created_at: string(),
  updated_at: string(),
});
export type ExchangeRate = InferOutput<typeof exchangeRateSchema>;

/** GET /api/exchange-rates query. Every filter is optional. */
export const listExchangeRatesQuerySchema = pipe(
  object({
    base_currency: optional(currencySchema),
    quote_currency: optional(currencySchema),
    start_month: optional(monthSchema),
    end_month: optional(monthSchema),
  }),
  check(
    (input) => !input.start_month || !input.end_month || input.start_month <= input.end_month,
    'start_month must not be after end_month'
  )
);
export type ListExchangeRatesQuery = InferOutput<typeof listExchangeRatesQuerySchema>;

export const exchangeRatePairSummarySchema = object({
  base_currency: currencySchema,
  quote_currency: currencySchema,
  /** The most recent stored month, null when the pair has no stored rate. */
  latest: nullable(object({ month: monthSchema, rate: fxRateSchema })),
  /** Median of the stored rates in the 12 months ending at `end_month`. */
  median_12m: nullable(
    object({
      rate: fxRateSchema,
      end_month: monthSchema,
      months_used: pipe(number(), integer(), minValue(0)),
      source: picklist(['median', 'default']),
    })
  ),
});
export type ExchangeRatePairSummary = InferOutput<typeof exchangeRatePairSummarySchema>;

export const listExchangeRatesResponseSchema = object({
  /** Newest month first. */
  rates: array(exchangeRateSchema),
  /** One entry per currency pair that has stored rates, after filtering. */
  pairs: array(exchangeRatePairSummarySchema),
  /** Workspace fallback: primary-currency units per 1 unit of the secondary currency. */
  default_fx_rate: nullable(defaultFxRateSchema),
});
export type ListExchangeRatesResponse = InferOutput<typeof listExchangeRatesResponseSchema>;

export const exchangeRateInputSchema = pipe(
  object({
    base_currency: currencySchema,
    quote_currency: currencySchema,
    month: monthSchema,
    rate: fxRateSchema,
  }),
  check(
    (input) => input.base_currency !== input.quote_currency,
    'Base and quote currency must differ'
  )
);
export type ExchangeRateInput = InferOutput<typeof exchangeRateInputSchema>;

export const MAX_EXCHANGE_RATES_PER_REQUEST = 240;

/**
 * POST /api/exchange-rates body. Upserts by pair and month, so the same request imports a
 * history and corrects a single month. All entries are written, or none.
 */
export const upsertExchangeRatesRequestSchema = object({
  rates: pipe(
    array(exchangeRateInputSchema),
    minLength(1, 'At least one rate is required'),
    maxLength(
      MAX_EXCHANGE_RATES_PER_REQUEST,
      `At most ${MAX_EXCHANGE_RATES_PER_REQUEST} rates per request`
    )
  ),
});
export type UpsertExchangeRatesRequest = InferOutput<typeof upsertExchangeRatesRequestSchema>;

export const upsertExchangeRatesResponseSchema = object({
  rates: array(exchangeRateSchema),
});
export type UpsertExchangeRatesResponse = InferOutput<typeof upsertExchangeRatesResponseSchema>;

const percentInputSchema = (label: string, max: number) =>
  pipe(
    string(),
    regex(/^\d{1,3}(\.\d{1,2})?$/, `${label} must be a number with up to 2 decimal places`),
    check(
      (value) => Number(value) > 0 && Number(value) <= max,
      `${label} must be above 0 and at most ${max}`
    )
  );

export { REAL_RETURN_RANGE, TARGET_AGE_RANGE };
export const CAUTIOUS_RATE_MESSAGE = 'The cautious rate must not be above the withdrawal rate';

const realReturnSchema = pipe(
  string(),
  regex(/^\d{1,3}(\.\d{1,2})?$/, 'Real return must be a number with up to 2 decimal places'),
  check(
    (value) => Number(value) >= REAL_RETURN_RANGE.min && Number(value) <= REAL_RETURN_RANGE.max,
    `Real return must be between ${REAL_RETURN_RANGE.min} and ${REAL_RETURN_RANGE.max}`
  )
);

const targetAgeMessage = `Target FIRE age must be between ${TARGET_AGE_RANGE.min} and ${TARGET_AGE_RANGE.max}`;

export const FIRE_SETTINGS_DEFAULTS = {
  birth_year: null,
  target_fire_age: null,
  default_real_return_pct: '4.5',
  primary_swr_pct: '4.0',
  conservative_swr_pct: '3.5',
  emergency_fund_months: 12,
  default_fx_rate: null,
  target_mix: null,
} as const;

/**
 * Rows of the report's classification check kept as they are (`classificationReviewKey`). The
 * whole record shares a 4096-byte workspace_meta value, so the list stays short.
 */
export const MAX_CLASSIFICATION_REVIEWS = 60;
const classificationReviewKeySchema = pipe(
  string(),
  regex(
    /^(category:[\w-]{1,64}:consumption|account:[\w-]{1,64}:other)$/,
    'A review names a category kept as everyday spending or an account kept as Other'
  )
);
const classificationReviewedSchema = pipe(
  array(classificationReviewKeySchema),
  maxLength(MAX_CLASSIFICATION_REVIEWS, `At most ${MAX_CLASSIFICATION_REVIEWS} reviews are kept`)
);

const targetShareSchema = pipe(
  number(TARGET_SHARE_MESSAGE),
  integer(TARGET_SHARE_MESSAGE),
  minValue(0, TARGET_SHARE_MESSAGE),
  maxValue(100, TARGET_SHARE_MESSAGE)
);

export const targetMixSchema = pipe(
  object({
    stock: targetShareSchema,
    bond: targetShareSchema,
    mutual_fund: targetShareSchema,
    gold: targetShareSchema,
  }),
  check((mix) => targetMixTotal(mix) === 100, TARGET_MIX_TOTAL_MESSAGE)
);
export type TargetMix = InferOutput<typeof targetMixSchema>;

const fireSettingsFields = object({
  birth_year: nullable(
    pipe(
      number(),
      integer('Birth year must be a whole year'),
      minValue(1900, 'Birth year must be 1900 or later'),
      maxValue(2100, 'Birth year must be 2100 or earlier')
    )
  ),
  target_fire_age: nullable(
    pipe(
      number(),
      integer(targetAgeMessage),
      minValue(TARGET_AGE_RANGE.min, targetAgeMessage),
      maxValue(TARGET_AGE_RANGE.max, targetAgeMessage)
    )
  ),
  default_real_return_pct: realReturnSchema,
  primary_swr_pct: percentInputSchema('Primary withdrawal rate', 20),
  conservative_swr_pct: percentInputSchema('Conservative withdrawal rate', 20),
  emergency_fund_months: pipe(number(), integer(), minValue(0), maxValue(120)),
  /** Primary-currency units per 1 unit of the secondary currency, used when no rate is stored. */
  default_fx_rate: nullable(defaultFxRateSchema),
  target_mix: optional(nullable(targetMixSchema), null),
  // Records saved before this field existed have none
  classification_reviewed: optional(classificationReviewedSchema, () => []),
});

/** A cautious rate asks for a bigger portfolio, so it cannot be above the withdrawal rate. */
export const fireSettingsSchema = pipe(
  fireSettingsFields,
  forward(
    check(
      (settings) => Number(settings.conservative_swr_pct) <= Number(settings.primary_swr_pct),
      CAUTIOUS_RATE_MESSAGE
    ),
    ['conservative_swr_pct']
  )
);
export type FireSettings = InferOutput<typeof fireSettingsSchema>;

/** Partial update: a field left out keeps its stored value. */
export const updateFireSettingsSchema = object({
  birth_year: optional(fireSettingsFields.entries.birth_year),
  target_fire_age: optional(fireSettingsFields.entries.target_fire_age),
  default_real_return_pct: optional(fireSettingsFields.entries.default_real_return_pct),
  primary_swr_pct: optional(fireSettingsFields.entries.primary_swr_pct),
  conservative_swr_pct: optional(fireSettingsFields.entries.conservative_swr_pct),
  emergency_fund_months: optional(fireSettingsFields.entries.emergency_fund_months),
  default_fx_rate: optional(fireSettingsFields.entries.default_fx_rate),
  target_mix: optional(nullable(targetMixSchema)),
  /** Adds one row to `classification_reviewed`; the list itself is never sent whole. */
  keep_classification: optional(classificationReviewKeySchema),
});
export type UpdateFireSettingsInput = InferOutput<typeof updateFireSettingsSchema>;

/** Both dates are required for this tool. */
export const monthlySummaryRequestSchema = pipe(
  object({ start_date: isoDateSchema, end_date: isoDateSchema }),
  check((input) => rangeIsOrdered(input), 'start_date must not be after end_date'),
  check((input) => rangeIsBounded(input), `The range can cover at most ${MAX_RANGE_MONTHS} months`)
);
export type MonthlySummaryRequest = InferOutput<typeof monthlySummaryRequestSchema>;

export const monthlyCurrencyTotalsSchema = object({
  currency: currencySchema,
  /** Native-currency totals, before conversion. Like `income`, this leaves out pass-through income. */
  income: decimalStringSchema,
  gross_expense: decimalStringSchema,
});

export const monthlySummaryRowSchema = object({
  month: monthSchema,
  /** Rate applied to the secondary currency this month; null with a single currency or no rate. */
  fx_rate: nullable(reportedFxRateSchema),
  fx_rate_source: nullable(fxRateSourceSchema),
  /** Income in the primary currency, pass-through income (reimbursements received) left out. */
  income: decimalStringSchema,
  passive_income: decimalStringSchema,
  /** Every expense, including pass-through and forced savings. Transfers never count. */
  gross_expense: decimalStringSchema,
  pass_through: decimalStringSchema,
  forced_savings: decimalStringSchema,
  /** gross_expense - pass_through - forced_savings */
  net_burn: decimalStringSchema,
  /** (income - net_burn) / income * 100; null when income is zero. */
  savings_rate_pct: nullable(decimalStringSchema),
  by_currency: array(monthlyCurrencyTotalsSchema),
});
export type MonthlySummaryRow = InferOutput<typeof monthlySummaryRowSchema>;

export const monthlySummaryTotalsSchema = object({
  income: decimalStringSchema,
  passive_income: decimalStringSchema,
  gross_expense: decimalStringSchema,
  pass_through: decimalStringSchema,
  forced_savings: decimalStringSchema,
  net_burn: decimalStringSchema,
  savings_rate_pct: nullable(decimalStringSchema),
});
export type MonthlySummaryTotals = InferOutput<typeof monthlySummaryTotalsSchema>;

export const monthlySummaryResponseSchema = object({
  range: dateRangeSchema,
  currency: currencySchema,
  /** One row per calendar month in the range, oldest first, months with no activity included. */
  months: array(monthlySummaryRowSchema),
  totals: monthlySummaryTotalsSchema,
  /** Currencies with activity that had no usable rate; their amounts are left out of the totals. */
  missing_fx: array(currencySchema),
});
export type MonthlySummaryResponse = InferOutput<typeof monthlySummaryResponseSchema>;

/** The tool takes no arguments. */
export const netWorthBreakdownRequestSchema = object({});
export type NetWorthBreakdownRequest = InferOutput<typeof netWorthBreakdownRequestSchema>;

export const appliedFxRateSchema = object({
  base_currency: currencySchema,
  quote_currency: currencySchema,
  rate: reportedFxRateSchema,
  source: fxRateSourceSchema,
  source_month: nullable(monthSchema),
});
export type AppliedFxRate = InferOutput<typeof appliedFxRateSchema>;

export const assetClassBreakdownSchema = object({
  asset_class: assetClassSchema,
  /** Converted to the primary currency at the latest spot rate. */
  total: decimalStringSchema,
  pct_of_assets: nullable(decimalStringSchema),
  account_count: pipe(number(), integer(), minValue(0)),
  by_currency: array(
    object({
      currency: currencySchema,
      /** Native-currency balance. */
      amount: decimalStringSchema,
      amount_converted: nullable(decimalStringSchema),
      account_count: pipe(number(), integer(), minValue(0)),
    })
  ),
});
export type AssetClassBreakdown = InferOutput<typeof assetClassBreakdownSchema>;

export const currencyExposureSchema = object({
  currency: currencySchema,
  /** Native-currency totals. */
  assets: decimalStringSchema,
  debt: decimalStringSchema,
  assets_converted: nullable(decimalStringSchema),
  debt_converted: nullable(decimalStringSchema),
  pct_of_assets: nullable(decimalStringSchema),
});
export type CurrencyExposure = InferOutput<typeof currencyExposureSchema>;

export const STALE_ACCOUNT_DAYS = 30;

export const staleAccountSchema = object({
  id: string(),
  name: string(),
  type: string(),
  asset_class: union([assetClassSchema, literal('debt')]),
  currency: currencySchema,
  balance: decimalStringSchema,
  last_updated: isoDateSchema,
  days_since_update: pipe(number(), integer(), minValue(0)),
});
export type StaleAccount = InferOutput<typeof staleAccountSchema>;

export const xirrStatusSchema = picklist([
  'ok',
  'flows_not_recorded',
  'no_cashflows',
  'insufficient_cashflows',
  'no_sign_change',
  'not_converged',
]);
export type XirrStatus = InferOutput<typeof xirrStatusSchema>;

const performanceFields = {
  /** Contributions minus withdrawals: the cost basis. */
  net_invested: decimalStringSchema,
  current_value: decimalStringSchema,
  unrealized_gain: nullable(decimalStringSchema),
  unrealized_gain_pct: nullable(decimalStringSchema),
  /** Annualized money-weighted return in percent, 4 decimals; null unless `xirr_status` is ok. */
  xirr_pct: nullable(decimalStringSchema),
  xirr_status: xirrStatusSchema,
};

export const accountPerformanceSchema = object({
  account_id: string(),
  name: string(),
  type: string(),
  asset_class: assetClassSchema,
  /** Amounts on this row are in the account's own currency. */
  currency: currencySchema,
  flows_recorded: boolean(),
  ...performanceFields,
});
export type AccountPerformance = InferOutput<typeof accountPerformanceSchema>;

export const assetClassPerformanceSchema = object({
  asset_class: assetClassSchema,
  account_count: pipe(number(), integer(), minValue(0)),
  accounts_without_flows: pipe(number(), integer(), minValue(0)),
  /** Amounts on this row are in the primary currency. */
  ...performanceFields,
});
export type AssetClassPerformance = InferOutput<typeof assetClassPerformanceSchema>;

export const netWorthBreakdownResponseSchema = object({
  as_of: isoDateSchema,
  currency: currencySchema,
  /** Latest spot rate per non-primary currency held. */
  fx_rates: array(appliedFxRateSchema),
  total_assets: decimalStringSchema,
  total_debt: decimalStringSchema,
  net_worth: decimalStringSchema,
  /** Cash, bank and e-wallet balances. */
  liquid_cash: decimalStringSchema,
  /** bond + mutual_fund + stock + gold */
  investable: decimalStringSchema,
  /** Assets only; debt is reported in `total_debt` and `by_currency`. */
  by_asset_class: array(assetClassBreakdownSchema),
  by_currency: array(currencyExposureSchema),
  stale_threshold_days: number(),
  /** Active accounts whose balance was last updated more than `stale_threshold_days` ago. */
  stale_accounts: array(staleAccountSchema),
  /** True when the token lacks `accounts:read`, so `stale_accounts` was emptied. */
  account_rows_withheld: boolean(),
  investment_performance: array(assetClassPerformanceSchema),
  missing_fx: array(currencySchema),
});
export type NetWorthBreakdownResponse = InferOutput<typeof netWorthBreakdownResponseSchema>;

/**
 * `GET /api/reports/fire` query and `get_fire_summary` arguments. Send both dates or neither;
 * with neither the range is the 12 full months before the current workspace month.
 */
export const fireSummaryRequestSchema = pipe(
  object({
    start_date: optional(isoDateSchema),
    end_date: optional(isoDateSchema),
  }),
  check((input) => rangeIsComplete(input), 'Send both start_date and end_date, or neither'),
  check((input) => rangeIsOrdered(input), 'start_date must not be after end_date'),
  check((input) => rangeIsBounded(input), `The range can cover at most ${MAX_RANGE_MONTHS} months`)
);
export type FireSummaryRequest = InferInput<typeof fireSummaryRequestSchema>;

export const fireKpisSchema = object({
  /** (income - net burn) / income over the range, forced savings counted as saved. */
  true_savings_rate_pct: nullable(decimalStringSchema),
  /** Net burn per month, averaged over `months_averaged`. */
  true_monthly_burn: decimalStringSchema,
  /** true_monthly_burn * 12 */
  annualized_burn: decimalStringSchema,
  /** (average monthly income - true_monthly_burn) * 12 */
  annual_surplus: decimalStringSchema,
  /** annual_surplus less a year of forced savings, which land outside the investable portfolio. */
  investable_contribution: decimalStringSchema,
  /** Assets minus debt at the latest spot rate. */
  net_worth_spot: decimalStringSchema,
  /** bond + mutual_fund + stock + gold */
  invested_plus_gold: decimalStringSchema,
  liquid_cash: decimalStringSchema,
  /** liquid_cash / true_monthly_burn; null when burn is zero. */
  liquid_runway_months: nullable(decimalStringSchema),
  /** emergency_fund_months * true_monthly_burn */
  emergency_fund_target: decimalStringSchema,
  /** liquid_cash above the emergency fund target, never below zero. */
  excess_cash_above_ef: decimalStringSchema,
  /** Income in categories marked passive, every currency converted, over the range. */
  passive_income_total: decimalStringSchema,
  /** passive_income_total / net burn over the range; null when burn is zero. */
  passive_coverage_pct: nullable(decimalStringSchema),
  /** annualized_burn / primary_swr_pct (25x at 4%). */
  fire_number_primary: decimalStringSchema,
  /** annualized_burn / conservative_swr_pct (28.6x at 3.5%). */
  fire_number_conservative: decimalStringSchema,
});
export type FireKpis = InferOutput<typeof fireKpisSchema>;

export const fireCategoryTagSchema = picklist([
  'fixed',
  'flexible',
  'pass_through',
  'forced_savings',
]);
export type FireCategoryTag = InferOutput<typeof fireCategoryTagSchema>;

export const fireCategorySchema = object({
  /** Null for expenses recorded without a category. */
  category_id: nullable(string()),
  name: string(),
  intent: categoryIntentSchema,
  tag: fireCategoryTagSchema,
  /** Converted total over the range. */
  total: decimalStringSchema,
  monthly_average: decimalStringSchema,
  /** Share of gross expense. */
  pct_of_gross_expense: nullable(decimalStringSchema),
});
export type FireCategory = InferOutput<typeof fireCategorySchema>;

export const fireAllocationSchema = object({
  total_assets: decimalStringSchema,
  by_asset_class: array(
    object({
      asset_class: assetClassSchema,
      amount: decimalStringSchema,
      pct: nullable(decimalStringSchema),
    })
  ),
  by_currency: array(
    object({
      currency: currencySchema,
      /** Native-currency assets. */
      amount: decimalStringSchema,
      amount_converted: nullable(decimalStringSchema),
      pct: nullable(decimalStringSchema),
    })
  ),
});
export type FireAllocation = InferOutput<typeof fireAllocationSchema>;

export const installmentRolloffSchema = object({
  template_id: string(),
  name: string(),
  installment_label: nullable(string()),
  category_id: string(),
  category_name: string(),
  currency: currencySchema,
  /** Native amount of one occurrence. */
  amount: decimalStringSchema,
  frequency: picklist(['weekly', 'monthly']),
  interval_count: pipe(number(), integer(), minValue(1)),
  total_occurrences: pipe(number(), integer(), minValue(1)),
  /** Paid, or due on or before `as_of` and not skipped: an unconfirmed past occurrence counts. */
  completed_occurrences: pipe(number(), integer(), minValue(0)),
  skipped_occurrences: pipe(number(), integer(), minValue(0)),
  /** Still to come. With completed and skipped it adds up to the scheduled occurrences. */
  remaining_occurrences: pipe(number(), integer(), minValue(0)),
  /** Due date of the last scheduled occurrence, always after `as_of` for a listed installment. */
  end_date: isoDateSchema,
  /** Cost of one month of this installment in the primary currency. */
  monthly_amount: nullable(decimalStringSchema),
  /** Burn freed each year once the installment ends: monthly_amount * 12. */
  freed_annual_burn: nullable(decimalStringSchema),
  /** False when the category is pass-through or forced savings, so it never was in net burn. */
  counts_toward_burn: boolean(),
});
export type InstallmentRolloff = InferOutput<typeof installmentRolloffSchema>;

/**
 * Roll-offs split by `counts_toward_burn`. Sums are of the rounded rows in the primary currency;
 * `unconverted` counts rows left out of the sums for want of an exchange rate.
 */
export const installmentTotalsSchema = object({
  in_burn: object({
    count: pipe(number(), integer(), minValue(0)),
    monthly_amount: decimalStringSchema,
    freed_annual_burn: decimalStringSchema,
    unconverted: pipe(number(), integer(), minValue(0)),
  }),
  outside_burn: object({
    count: pipe(number(), integer(), minValue(0)),
    monthly_amount: decimalStringSchema,
    unconverted: pipe(number(), integer(), minValue(0)),
  }),
});
export type InstallmentTotals = InferOutput<typeof installmentTotalsSchema>;

export const fireSummaryResponseSchema = object({
  range: dateRangeSchema,
  as_of: isoDateSchema,
  currency: currencySchema,
  secondary_currency: nullable(currencySchema),
  settings: fireSettingsSchema,
  /**
   * Months every average divides by: from the first month in the range with an income or
   * expense record through the end of the range. 0 when the range has no records.
   */
  months_averaged: pipe(number(), integer(), minValue(0)),
  first_active_month: nullable(monthSchema),
  /** Latest spot rate per non-primary currency held, used for the balance figures. */
  fx_rates: array(appliedFxRateSchema),
  kpis: fireKpisSchema,
  monthly: array(monthlySummaryRowSchema),
  /** Expense categories with spend in the range, largest first. */
  categories: array(fireCategorySchema),
  allocation: fireAllocationSchema,
  investment_performance: array(assetClassPerformanceSchema),
  /** Active installments, soonest end date first. */
  installment_rolloffs: array(installmentRolloffSchema),
  installment_totals: installmentTotalsSchema,
  missing_fx: array(currencySchema),
});
export type FireSummaryResponse = InferOutput<typeof fireSummaryResponseSchema>;

const booleanParamSchema = picklist(['true', 'false']);

export const WITHDRAWAL_RATES = ['primary', 'conservative'] as const;
export type WithdrawalRate = (typeof WITHDRAWAL_RATES)[number];

/**
 * `GET /api/reports/fire/projection` query: the FIRE report's range plus the simulator
 * controls. The range follows `fireSummaryRequestSchema`: both dates or neither.
 */
export const fireProjectionRequestSchema = pipe(
  object({
    start_date: optional(isoDateSchema),
    end_date: optional(isoDateSchema),
    /** Yearly return after inflation, in percent. */
    real_return_pct: percentInputSchema('Real return', 30),
    /** Add the cash above the emergency fund to the starting portfolio. */
    deploy_excess_cash: optional(booleanParamSchema, 'false'),
    /** Invest an installment's payments once it ends, and take them out of burn. */
    redirect_rolloffs: optional(booleanParamSchema, 'false'),
    /** Yearly spending cut moved from burn to savings; clamped to the yearly burn. */
    annual_trim: optional(nonNegativeAmountSchema('Annual trim'), '0'),
    stop_work_years: optional(
      pipe(string(), regex(/^\d{1,2}$/, 'stop_work_years must be a whole number of years'))
    ),
    part_time_income: optional(nonNegativeAmountSchema('Part-time income')),
    withdrawal: optional(picklist(WITHDRAWAL_RATES), 'primary'),
  }),
  check((input) => rangeIsComplete(input), 'Send both start_date and end_date, or neither'),
  check((input) => rangeIsOrdered(input), 'start_date must not be after end_date'),
  check((input) => rangeIsBounded(input), `The range can cover at most ${MAX_RANGE_MONTHS} months`)
);
export type FireProjectionRequest = InferInput<typeof fireProjectionRequestSchema>;

export const fireProjectionYearSchema = object({
  /** 0 is `as_of`, 1 is twelve months later. */
  index: pipe(number(), integer(), minValue(0)),
  year: pipe(number(), integer()),
  /** Null when the FIRE plan has no birth year. */
  age: nullable(pipe(number(), integer())),
  /** Added at the end of this year; "0" for year 0. */
  contribution: decimalStringSchema,
  portfolio: decimalStringSchema,
  /** Yearly burn in this year over the primary withdrawal rate. */
  target_primary: decimalStringSchema,
  target_conservative: decimalStringSchema,
  /** portfolio - target_primary; negative while the portfolio is short of the target. */
  gap_to_primary: decimalStringSchema,
});
export type FireProjectionYear = InferOutput<typeof fireProjectionYearSchema>;

const yearIndexSchema = pipe(number(), integer(), minValue(0));

export const fireComparisonSchema = object({
  stop_work_index: pipe(number(), integer(), minValue(1)),
  part_time_income: decimalStringSchema,
  withdrawal: picklist(WITHDRAWAL_RATES),
  keep_saving: object({ index: nullable(yearIndexSchema), needed: decimalStringSchema }),
  stop_saving: object({
    index: nullable(yearIndexSchema),
    needed: decimalStringSchema,
    portfolio: array(decimalStringSchema),
  }),
  part_time: object({
    index: nullable(yearIndexSchema),
    needed: decimalStringSchema,
    portfolio: array(decimalStringSchema),
  }),
});
export type FireComparison = InferOutput<typeof fireComparisonSchema>;

export const fireProjectionResponseSchema = object({
  range: dateRangeSchema,
  as_of: isoDateSchema,
  currency: currencySchema,
  /** The controls this projection was computed for. */
  options: object({
    real_return_pct: decimalStringSchema,
    deploy_excess_cash: boolean(),
    redirect_rolloffs: boolean(),
    annual_trim: decimalStringSchema,
  }),
  /** Investable net worth today, before any excess cash is added. */
  starting_portfolio: decimalStringSchema,
  /** Targets as multiples of yearly burn: "25" at 4%, "28.6" at 3.5%. */
  target_multiples: object({ primary: string(), conservative: string() }),
  /** One row per year, today first, in today's money. */
  years: array(fireProjectionYearSchema),
  /** `index` of the first year that covers each target; null when none does. */
  reaches_primary_index: nullable(pipe(number(), integer(), minValue(0))),
  reaches_conservative_index: nullable(pipe(number(), integer(), minValue(0))),
  comparison: fireComparisonSchema,
});
export type FireProjectionResponse = InferOutput<typeof fireProjectionResponseSchema>;

export const nextDepositRequestSchema = object({
  deposit: optional(nonNegativeAmountSchema('Deposit')),
});
export type NextDepositRequest = InferInput<typeof nextDepositRequestSchema>;

export const nextDepositClassSchema = object({
  asset_class: picklist(TARGET_MIX_CLASSES),
  balance: decimalStringSchema,
  current_pct: nullable(decimalStringSchema),
  target_pct: nullable(pipe(number(), integer(), minValue(0), maxValue(100))),
  deposit_share: nullable(decimalStringSchema),
});
export type NextDepositClass = InferOutput<typeof nextDepositClassSchema>;

export const nextDepositResponseSchema = object({
  as_of: isoDateSchema,
  currency: currencySchema,
  target_mix: nullable(targetMixSchema),
  deposit: decimalStringSchema,
  counted_total: decimalStringSchema,
  classes: array(nextDepositClassSchema),
  stale_threshold_days: pipe(number(), integer(), minValue(1)),
  stale_account_count: pipe(number(), integer(), minValue(0)),
  missing_fx: array(
    object({ currency: currencySchema, account_count: pipe(number(), integer(), minValue(1)) })
  ),
});
export type NextDepositResponse = InferOutput<typeof nextDepositResponseSchema>;

const sinkingFundNameSchema = pipe(
  string(),
  minLength(1, 'Name is required'),
  maxLength(100, 'Name must not exceed 100 characters')
);

export const createSinkingFundSchema = object({
  name: sinkingFundNameSchema,
  target_amount: positiveAmountSchema('Target amount'),
  monthly_allocation: nonNegativeAmountSchema('Monthly allocation'),
  currency: currencySchema,
  linked_category_id: optional(nullable(pipe(string(), minLength(1)))),
  /** First month an allocation accrues. Defaults to the current workspace month. */
  start_month: optional(monthSchema),
});
export type CreateSinkingFundInput = InferOutput<typeof createSinkingFundSchema>;

export const updateSinkingFundSchema = object({
  name: optional(sinkingFundNameSchema),
  target_amount: optional(positiveAmountSchema('Target amount')),
  monthly_allocation: optional(nonNegativeAmountSchema('Monthly allocation')),
  linked_category_id: optional(nullable(pipe(string(), minLength(1)))),
  start_month: optional(monthSchema),
  is_active: optional(boolean()),
});
export type UpdateSinkingFundInput = InferOutput<typeof updateSinkingFundSchema>;

export const sinkingFundSchema = object({
  id: string(),
  name: string(),
  target_amount: decimalStringSchema,
  monthly_allocation: decimalStringSchema,
  currency: currencySchema,
  linked_category_id: nullable(string()),
  start_month: monthSchema,
  is_active: boolean(),
  /** Allocations accrued since `start_month`, minus spend in the linked category, 0 to target. */
  reserved_amount: decimalStringSchema,
  /** Spend in the linked category since `start_month`; "0" without a linked category. */
  spent_amount: decimalStringSchema,
  pct_funded: nullable(decimalStringSchema),
});
export type SinkingFund = InferOutput<typeof sinkingFundSchema>;

export const safeToSpendResponseSchema = object({
  as_of: isoDateSchema,
  currency: currencySchema,
  /** Converted to the primary currency at the latest spot rate. */
  liquid_cash: decimalStringSchema,
  reserved: decimalStringSchema,
  /** liquid_cash - reserved. Negative when the buckets reserve more cash than there is. */
  safe_to_spend: decimalStringSchema,
  by_currency: array(
    object({
      currency: currencySchema,
      liquid_cash: decimalStringSchema,
      reserved: decimalStringSchema,
      safe_to_spend: decimalStringSchema,
    })
  ),
  funds: array(sinkingFundSchema),
  missing_fx: array(currencySchema),
});
export type SafeToSpendResponse = InferOutput<typeof safeToSpendResponseSchema>;

export const ACCOUNT_CASHFLOW_TYPES = ['contribution', 'withdrawal', 'valuation'] as const;
export const accountCashflowTypeSchema = picklist(ACCOUNT_CASHFLOW_TYPES);
export type AccountCashflowType = InferOutput<typeof accountCashflowTypeSchema>;

export const createAccountCashflowSchema = object({
  account_id: pipe(string(), minLength(1)),
  type: accountCashflowTypeSchema,
  amount: positiveAmountSchema(),
  /** Defaults to the account's currency and must match it. */
  currency: optional(currencySchema),
  date: isoDateSchema,
  notes: optional(nullable(pipe(string(), maxLength(200)))),
});
export type CreateAccountCashflowInput = InferOutput<typeof createAccountCashflowSchema>;

export const accountCashflowSchema = object({
  id: string(),
  account_id: string(),
  type: accountCashflowTypeSchema,
  amount: decimalStringSchema,
  currency: currencySchema,
  date: isoDateSchema,
  notes: nullable(string()),
});
export type AccountCashflow = InferOutput<typeof accountCashflowSchema>;

export const investmentPerformanceResponseSchema = object({
  as_of: isoDateSchema,
  currency: currencySchema,
  accounts: array(accountPerformanceSchema),
  /** True when the token lacks `accounts:read`, so `accounts` was emptied. */
  account_rows_withheld: boolean(),
  asset_classes: array(assetClassPerformanceSchema),
  missing_fx: array(currencySchema),
});
export type InvestmentPerformanceResponse = InferOutput<typeof investmentPerformanceResponseSchema>;
