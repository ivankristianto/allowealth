/**
 * Request and response contract for the investment schedule. REST routes and pages share it.
 * No server imports, so client scripts can use the types.
 *
 * Money and rates are decimal strings. Holding amounts are in the account's currency;
 * `converted` amounts and every total are in the workspace's primary currency.
 */
import {
  array,
  check,
  forward,
  maxLength,
  nullable,
  nullish,
  object,
  optional,
  picklist,
  pipe,
  regex,
  string,
  type InferOutput,
} from 'valibot';
import type { Currency } from '@/lib/constants/currency';
import { isoDateSchema } from '@/lib/contracts/fire-analytics';
import { INSTRUMENT_GROUPS, SCHEDULE_FREQUENCIES } from '@/lib/constants/schedule';
import { nonNegativeAmountSchema, positiveAmountSchema } from '@/lib/validation/amount';
import { RATE_DECIMALS, RATE_PATTERN } from '@/lib/validation/rate';

export const instrumentGroupSchema = picklist(INSTRUMENT_GROUPS);
export const scheduleFrequencySchema = picklist(SCHEDULE_FREQUENCIES);

export const ratePctSchema = pipe(
  string(),
  regex(RATE_PATTERN, `Rate must be a percentage with up to ${RATE_DECIMALS} decimal places`),
  check((value) => Number(value) < 100, 'Rate must be below 100')
);

const PERIODIC = new Set(['monthly', 'quarterly', 'semiannual', 'annual']);

const scheduleTermsFields = {
  instrument_group: instrumentGroupSchema,
  principal: positiveAmountSchema('Principal'),
  coupon_rate_pct: nullish(ratePctSchema),
  frequency: scheduleFrequencySchema,
  first_payment_date: nullish(isoDateSchema),
  purchase_date: isoDateSchema,
  maturity_date: nullish(isoDateSchema),
  disposed_on: nullish(isoDateSchema),
  purchase_price: nullish(positiveAmountSchema('Purchase price')),
  // Left out keeps the stored account; null clears it
  payout_account_id: nullish(pipe(string(), regex(/^[A-Za-z0-9_-]{1,64}$/, 'Invalid account id'))),
};

type TermsInput = InferOutput<ReturnType<typeof object<typeof scheduleTermsFields>>>;

/** PUT /api/accounts/:id/schedule: the whole schedule of one holding. */
export const upsertScheduleSchema = pipe(
  object(scheduleTermsFields),
  forward(
    check(
      (input: TermsInput) => input.frequency === 'manual' || Boolean(input.coupon_rate_pct),
      'A rate is required unless every month is typed by hand'
    ),
    ['coupon_rate_pct']
  ),
  forward(
    check(
      (input: TermsInput) => !PERIODIC.has(input.frequency) || Boolean(input.first_payment_date),
      'The first payment date is required for a repeating payment'
    ),
    ['first_payment_date']
  ),
  forward(
    check(
      (input: TermsInput) =>
        input.frequency !== 'at_maturity' ||
        Boolean(input.maturity_date) ||
        Boolean(input.first_payment_date),
      'A maturity date is required for a payment at maturity'
    ),
    ['maturity_date']
  ),
  forward(
    check(
      (input: TermsInput) => !input.maturity_date || input.maturity_date >= input.purchase_date,
      'Maturity cannot be before the purchase date'
    ),
    ['maturity_date']
  ),
  forward(
    check(
      (input: TermsInput) => !input.disposed_on || input.disposed_on >= input.purchase_date,
      'The sale date cannot be before the purchase date'
    ),
    ['disposed_on']
  )
);
export type UpsertScheduleInput = InferOutput<typeof upsertScheduleSchema>;

/** PUT /api/accounts/:id/schedule/overrides/:month */
export const setOverrideSchema = object({
  amount: nonNegativeAmountSchema('Amount'),
  note: optional(nullable(pipe(string(), maxLength(200, 'Note is too long')))),
});
export type SetOverrideInput = InferOutput<typeof setOverrideSchema>;

/** POST /api/accounts/:id/schedule/rate-steps */
export const createRateStepSchema = object({
  effective_from: isoDateSchema,
  rate_pct: ratePctSchema,
});
export type CreateRateStepInput = InferOutput<typeof createRateStepSchema>;

/** POST /api/schedule/receipts */
/** A month in the years the schedule pages accept. */
export const scheduleMonthSchema = pipe(
  string(),
  regex(/^(19|20|21)\d{2}-(0[1-9]|1[0-2])$/, 'Month must be YYYY-MM between 1900 and 2199')
);

export const linkReceiptSchema = object({
  transaction_id: pipe(string(), regex(/^[A-Za-z0-9_-]{1,64}$/, 'Invalid transaction id')),
  account_id: pipe(string(), regex(/^[A-Za-z0-9_-]{1,64}$/, 'Invalid account id')),
  /** The month the payment was due, when the money arrived the month after. */
  month: optional(scheduleMonthSchema),
});
export type LinkReceiptInput = InferOutput<typeof linkReceiptSchema>;

export const idSchema = (label: string) =>
  pipe(string(), regex(/^[A-Za-z0-9_-]{1,64}$/, `Invalid ${label} id`));

/** POST /api/schedule/payments: record an open payment month as an income transaction. */
export const recordPaymentSchema = object({
  account_id: idSchema('holding'),
  month: scheduleMonthSchema,
  amount: positiveAmountSchema('Amount'),
  date: isoDateSchema,
  landing_account_id: idSchema('account'),
  category_id: idSchema('category'),
  description: optional(pipe(string(), maxLength(500, 'Description is too long'))),
});
export type RecordPaymentInput = InferOutput<typeof recordPaymentSchema>;

export const openPaymentsQuerySchema = object({
  account_id: optional(idSchema('holding')),
});

const yearSchema = pipe(
  string(),
  regex(/^(19|20|21)\d{2}$/, 'Year must be four digits between 1900 and 2199')
);

export const scheduleYearQuerySchema = object({
  year: optional(yearSchema),
  owner: optional(pipe(string(), regex(/^[A-Za-z0-9_-]{1,64}$/, 'Invalid owner id'))),
});

export const receiptCandidatesQuerySchema = object({
  account_id: linkReceiptSchema.entries.account_id,
  month: scheduleMonthSchema,
});

export const SCHEDULE_SETTINGS_DEFAULTS = {
  capital_gain_category_ids: [],
} as const;

export const scheduleSettingsSchema = object({
  /** Income categories that hold sale proceeds or gains: shown apart, outside passive coverage. */
  capital_gain_category_ids: pipe(array(string()), maxLength(50)),
});
export type ScheduleSettings = InferOutput<typeof scheduleSettingsSchema>;

export const updateScheduleSettingsSchema = object({
  capital_gain_category_ids: optional(scheduleSettingsSchema.entries.capital_gain_category_ids),
});
export type UpdateScheduleSettingsInput = InferOutput<typeof updateScheduleSettingsSchema>;

export type InstrumentGroup = InferOutput<typeof instrumentGroupSchema>;
export type ScheduleFrequency = InferOutput<typeof scheduleFrequencySchema>;
export type ScheduleCellBasis = 'received' | 'missed' | 'scheduled' | 'override' | 'empty';

export interface AccountSchedule {
  account_id: string;
  instrument_group: InstrumentGroup;
  principal: string;
  coupon_rate_pct: string | null;
  frequency: ScheduleFrequency;
  first_payment_date: string | null;
  purchase_date: string;
  maturity_date: string | null;
  disposed_on: string | null;
  purchase_price: string | null;
  /** The account the payments land in, when set. */
  payout_account_id: string | null;
}

export interface ScheduleOverride {
  month: string;
  amount: string;
  note: string | null;
}

export interface RateStep {
  id: string;
  effective_from: string;
  rate_pct: string;
}

export interface AccountScheduleDetail {
  schedule: AccountSchedule | null;
  overrides: ScheduleOverride[];
  rate_steps: RateStep[];
}

export interface ScheduleCell {
  month: string;
  held: boolean;
  matures: boolean;
  basis: ScheduleCellBasis;
  /** The one value of the cell in the account's currency; null when empty. */
  amount: string | null;
  /** `amount` in the primary currency; null when empty or no rate is known. */
  converted: string | null;
  /** What the schedule says: the override if any, else the computed amount. */
  expected: string | null;
  computed: string | null;
  override: string | null;
  fx_rate: string | null;
  payment_dates: string[];
  /** For a month that shows the schedule: when the payment should land. An estimate. */
  estimated_date: string | null;
  estimated_date_source: 'terms' | 'last_receipt' | null;
  /** For a received month: the date of its latest counting receipt. */
  received_date: string | null;
  /** Linked transactions that no longer count: not income, not passive, a gain or another currency. */
  unmatched_receipts: number;
}

export interface ScheduleHolding extends AccountSchedule {
  name: string;
  currency: Currency;
  status: 'active' | 'closed';
  owner_id: string;
  owner_name: string;
  /** The day of the month it pays on; null when neither the terms nor a receipt say. */
  payment_day: { day: number; source: 'terms' | 'last_receipt' } | null;
  /** Date of the latest linked receipt, when there is one. */
  last_receipt_date: string | null;
  payout_account_name: string | null;
  /** The one account its counted receipts landed in, offered when no payout account is set. */
  payout_suggestion: { id: string; name: string } | null;
  income_on_price_pct: string | null;
  money_moved_since: boolean;
  cells: ScheduleCell[];
  /** Year total in the account's currency and in the primary currency. */
  total: string;
  total_converted: string;
}

export interface ScheduleTotalsRow {
  months: string[];
  total: string;
}

export interface ScheduleRealizedRow extends ScheduleTotalsRow {
  category_id: string;
  name: string;
}

export interface ScheduleYearResponse {
  year: number;
  currency: Currency;
  current_month: string;
  today: string;
  /**
   * `before_records`: a past month from before the workspace's first record. `receipts`: whether
   * the month's paying cells are all received, some of them, or none.
   */
  months: Array<{
    month: string;
    closed: boolean;
    before_records: boolean;
    receipts: 'all' | 'some' | 'none';
  }>;
  owner_id: string | null;
  owners: Array<{ id: string; name: string }>;
  holdings: ScheduleHolding[];
  groups: Array<ScheduleTotalsRow & { instrument_group: InstrumentGroup; count: number }>;
  owner_totals: Array<ScheduleTotalsRow & { owner_id: string; owner_name: string }>;
  totals: ScheduleTotalsRow;
  missed_count: number;
  /** Headline figures in the primary currency, scheduled holdings only. */
  summary: {
    /** Received, still expected and before records: the year total of the grid. */
    expected: string;
    received: string;
    /** Not received yet, from the first recorded month onward. */
    remaining: string;
    /** The schedule of past months from before the first record: neither received nor awaited. */
    before_records: string;
    monthly_average: string;
    /** Total of the workspace's current month; null when it is outside this year. */
    current_month: string | null;
    /** Earliest estimated date, today or later, of a current-month payment not received yet. */
    next_payment_date: string | null;
  };
  realized: {
    /** Passive income not linked to a holding, per category. */
    passive: ScheduleRealizedRow[];
    passive_totals: ScheduleTotalsRow;
    /** Sale proceeds and gains, outside passive coverage. */
    gains: ScheduleRealizedRow[];
    gains_totals: ScheduleTotalsRow;
    /** Linked receipts plus unlinked passive income, a late payment in the month it was due. */
    passive_income_totals: ScheduleTotalsRow;
  };
  /** The rate used for months not received yet: the latest stored month-end rate. */
  future_fx: {
    currency: Currency;
    rate: string;
    /** The month the rate was stored for; null when it is the workspace default. */
    month: string | null;
    source: 'latest_month_end' | 'workspace_default';
  } | null;
  missing_fx: Currency[];
}

export interface ReceiptCandidate {
  transaction_id: string;
  date: string;
  amount: string;
  currency: Currency;
  description: string | null;
  landing_account: string;
  category: string | null;
  linked: boolean;
  /** The money arrived in the month after the one it is listed under. */
  late: boolean;
  /** Why a linked transaction no longer counts as a receipt; null when it does. */
  issue: ReceiptIssue | null;
  /** Landed outside the accounts this holding pays into; before its first link, outside its owner's. */
  elsewhere: boolean;
}

export type ReceiptIssue = 'not_income' | 'not_passive' | 'capital_gain' | 'currency';

export interface ExpenseScheduleRow {
  template_id: string;
  name: string;
  kind: 'installment' | 'bill';
  currency: Currency;
  status: string;
  /** False for a pass-through or forced savings category, as in the FIRE report's burn. */
  counts_toward_burn: boolean;
  /** Per month in the template's currency; null when nothing is due. */
  months: Array<{
    month: string;
    amount: string | null;
    converted: string | null;
    installment_number: number | null;
    is_last: boolean;
  }>;
  total_converted: string;
  installment: { total: number; end_month: string; monthly_converted: string } | null;
}

export interface ExpenseScheduleResponse {
  year: number;
  currency: Currency;
  current_month: string;
  months: Array<{ month: string; closed: boolean }>;
  rows: ExpenseScheduleRow[];
  groups: Array<ScheduleTotalsRow & { kind: 'installment' | 'bill'; count: number }>;
  totals: ScheduleTotalsRow;
  /** Installments whose last payment falls in this year. */
  ending: Array<{ name: string; end_month: string; monthly_freed: string; annual_freed: string }>;
  future_fx: ScheduleYearResponse['future_fx'];
  missing_fx: Currency[];
}

/** Where `month` stands: past and unpaid, this month, or next month (shown, not recordable yet). */
export type OpenPaymentState = 'overdue' | 'due' | 'upcoming';

/** One payment month of a holding with no counting receipt, computed from the schedule on read. */
export interface OpenPayment {
  account_id: string;
  name: string;
  owner_name: string;
  instrument_group: InstrumentGroup;
  currency: Currency;
  month: string;
  state: OpenPaymentState;
  /** False for next month: the money cannot have arrived yet. */
  recordable: boolean;
  /** The override if there is one, else the computed amount. Never includes principal. */
  amount: string;
  source: 'computed' | 'override';
  estimated_date: string | null;
  estimated_date_source: 'terms' | 'last_receipt' | null;
  /** Prefill for the payment date: the estimate, held between the month's start and today. */
  default_date: string;
  /** The holding matures this month: principal comes back as a transfer, not income. */
  matures: boolean;
  principal: string;
  /** `amount` in the primary currency at the latest month-end rate, for reference only. */
  converted: string | null;
  /** The stored payout account, else where the last counting receipt landed; null when closed. */
  landing_account: { id: string; name: string } | null;
  /** Category of the last counting receipt, when it is still a passive income category. */
  category: { id: string; name: string } | null;
}

/** An active passive income template paying into a holding's landing account: likely the same money. */
export interface DuplicateIncomeTemplate {
  template_id: string;
  name: string;
  amount: string;
  currency: Currency;
  account_name: string;
  holding_names: string[];
}

/** A holding's next open payment, for the Recurring list. */
export interface NextHoldingPayment extends OpenPayment {
  frequency: ScheduleFrequency;
}

export interface NextHoldingPaymentsResponse {
  currency: Currency;
  current_month: string;
  payments: NextHoldingPayment[];
}

export interface OpenPaymentsResponse {
  currency: Currency;
  current_month: string;
  today: string;
  /** Whether any holding has a schedule; Recurring adds the record dialog only when one does. */
  has_holdings: boolean;
  payments: OpenPayment[];
  duplicate_templates: DuplicateIncomeTemplate[];
}

/** A holding's payment month with a counting receipt, for Recurring's calendar. */
export interface ReceivedPayment {
  account_id: string;
  name: string;
  owner_name: string;
  instrument_group: InstrumentGroup;
  currency: Currency;
  month: string;
  /** Sum of the month's counting receipts, in the holding's currency. */
  amount: string;
  /** `amount` in the primary currency, at the month's rate; null when no rate is known. */
  converted: string | null;
  /** Date of the month's latest counting receipt; in the next month when it came late. */
  received_date: string;
}

/**
 * The viewed month on Recurring: payments still open, and those already received, including
 * last month's whose money arrived in the viewed month. The queue lists only the open ones.
 */
export interface MonthPaymentsResponse extends OpenPaymentsResponse {
  received: ReceivedPayment[];
}

/** Choices for the record payment form; accounts grouped like the holding's "Pays into" list. */
export interface PaymentFormChoices {
  account_groups: Array<{
    label: string;
    accounts: Array<{ id: string; name: string; currency: string }>;
  }>;
  categories: Array<{ id: string; name: string }>;
}

export interface RecordedPayment {
  transaction_id: string;
  account_id: string;
  month: string;
  /** Set when the money arrived the month after the one it pays. */
  due_month: string | null;
}

/**
 * Scheduled income and recurring expenses per month for any run of months, in the primary
 * currency. Expenses leave out paused templates and those that do not count toward burn.
 */
export interface ScheduleMonthRange {
  currency: Currency;
  current_month: string;
  months: string[];
  /** Per month: closed months show receipts, open ones the schedule (ADR 018). */
  closed: boolean[];
  income: {
    /** Only groups with a holding held or paying inside the run. */
    groups: Array<{ instrument_group: InstrumentGroup; months: string[] }>;
    totals: string[];
  };
  expenses: { bills: string[]; installments: string[] };
  /** Some holding is held or pays inside the run; false means no scheduled income to show. */
  has_holdings: boolean;
  future_fx: ScheduleYearResponse['future_fx'];
  missing_fx: Currency[];
}
