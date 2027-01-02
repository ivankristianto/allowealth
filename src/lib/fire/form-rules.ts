/** What each FIRE settings form accepts, as messages keyed by field name. Client-safe, no money math. */
import type { FieldErrors } from '@/lib/forms/field-errors.client';
import { AMOUNT_PATTERN } from '@/lib/validation/amount';

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
const RATE_PATTERN = /^\d{1,12}(\.\d{1,6})?$/;
const DEFAULT_RATE_PATTERN = /^\d{1,12}(\.\d{1,18})?$/;
const PERCENT_PATTERN = /^\d{1,3}(\.\d{1,2})?$/;
const WHOLE_NUMBER = /^\d+$/;

export const RATE_FORMAT_MESSAGE =
  'Use digits with a dot for decimals, up to 6 of them, such as 16250.5.';
const AMOUNT_FORMAT_MESSAGE = 'Use a plain number with up to 2 decimals, such as 500000.';

function wholeNumberIn(value: string, min: number, max: number): boolean {
  return WHOLE_NUMBER.test(value) && Number(value) >= min && Number(value) <= max;
}

function percentIn(value: string, min: number, max: number, minExclusive = false): boolean {
  if (!PERCENT_PATTERN.test(value)) return false;
  const number = Number(value);
  return (minExclusive ? number > min : number >= min) && number <= max;
}

/** The default rate takes 18 decimals: a strong primary currency prices the other in millionths. */
export function defaultRateError(rate: string): string | null {
  if (!DEFAULT_RATE_PATTERN.test(rate)) {
    return 'Use digits with a dot for decimals, up to 18 of them, such as 16250.5 or 0.0000631.';
  }
  return /[1-9]/.test(rate) ? null : 'The rate must be greater than 0.';
}

export function rateError(rate: string): string | null {
  if (rate === '') return 'Enter a rate.';
  if (!RATE_PATTERN.test(rate)) return RATE_FORMAT_MESSAGE;
  return /[1-9]/.test(rate) ? null : 'The rate must be greater than 0.';
}

export interface FirePlanLimits {
  currentYear: number;
  realReturn: { min: number; max: number };
  targetAge: { min: number; max: number };
}

/** Empty birth year, target age and default rate are allowed: they clear the stored value. */
export function validateFirePlan(
  values: Record<string, string>,
  limits: FirePlanLimits
): FieldErrors {
  const errors: FieldErrors = {};
  const { realReturn, targetAge, currentYear } = limits;
  const value = (name: string) => (values[name] ?? '').trim();

  if (value('birth_year') && !wholeNumberIn(value('birth_year'), 1900, currentYear)) {
    errors.birth_year = `Enter a year from 1900 to ${currentYear}, or leave it empty.`;
  }
  if (
    value('target_fire_age') &&
    !wholeNumberIn(value('target_fire_age'), targetAge.min, targetAge.max)
  ) {
    errors.target_fire_age = `Enter an age from ${targetAge.min} to ${targetAge.max}, or leave it empty.`;
  }
  if (!percentIn(value('default_real_return_pct'), realReturn.min, realReturn.max)) {
    errors.default_real_return_pct = `Enter a percentage from ${realReturn.min} to ${realReturn.max}, such as 4.5.`;
  }
  for (const name of ['primary_swr_pct', 'conservative_swr_pct']) {
    if (!percentIn(value(name), 0, 20, true)) {
      errors[name] = 'Enter a percentage above 0 and up to 20, such as 4.';
    }
  }
  if (
    !errors.primary_swr_pct &&
    !errors.conservative_swr_pct &&
    Number(value('conservative_swr_pct')) > Number(value('primary_swr_pct'))
  ) {
    errors.conservative_swr_pct = 'The cautious rate must not be above the withdrawal rate.';
  }
  if (!wholeNumberIn(value('emergency_fund_months'), 0, 120)) {
    errors.emergency_fund_months = 'Enter a whole number of months from 0 to 120.';
  }
  if (value('default_fx_rate')) {
    const error = defaultRateError(value('default_fx_rate'));
    if (error) errors.default_fx_rate = error;
  }
  return errors;
}

export function validateFxRate(values: { month: string; rate: string }): FieldErrors {
  const errors: FieldErrors = {};
  if (!MONTH_PATTERN.test(values.month.trim())) errors.month = 'Choose a month, such as 2026-01.';
  const rate = rateError(values.rate.trim());
  if (rate) errors.rate = rate;
  return errors;
}

/** Amounts arrive with their thousands separators already stripped. */
export function validateSinkingFund(values: {
  name: string;
  target_amount: string;
  monthly_allocation: string;
  start_month: string;
}): FieldErrors {
  const errors: FieldErrors = {};
  if (values.name.trim() === '') errors.name = 'Give the fund a name.';
  else if (values.name.trim().length > 100) errors.name = 'Use 100 characters or fewer.';
  if (!AMOUNT_PATTERN.test(values.target_amount)) errors.target_amount = AMOUNT_FORMAT_MESSAGE;
  else if (!/[1-9]/.test(values.target_amount)) {
    errors.target_amount = 'The target must be greater than 0.';
  }
  if (!AMOUNT_PATTERN.test(values.monthly_allocation)) {
    errors.monthly_allocation = AMOUNT_FORMAT_MESSAGE;
  }
  if (!MONTH_PATTERN.test(values.start_month.trim())) {
    errors.start_month = 'Choose a month, such as 2026-01.';
  }
  return errors;
}
