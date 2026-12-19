import type Decimal from 'decimal.js';
import { ZERO, toDecimal, type DecimalInput } from './money';
import { monthsBetween } from './months';

/**
 * Cash a sinking fund holds back as of `asOfMonth`: one allocation per month since
 * `start_month` (both ends included), minus what was already spent from it, kept between
 * zero and the target. Spending the saved amount empties the bucket, and it refills.
 */
export function reservedAmount(fund: {
  target_amount: DecimalInput;
  monthly_allocation: DecimalInput;
  start_month: string;
  asOfMonth: string;
  spent?: DecimalInput;
}): Decimal {
  const monthsAccrued = monthsBetween(fund.start_month, fund.asOfMonth) + 1;
  if (monthsAccrued <= 0) return ZERO;

  const accrued = toDecimal(fund.monthly_allocation).times(monthsAccrued);
  const balance = accrued.minus(toDecimal(fund.spent ?? 0));
  const target = toDecimal(fund.target_amount);
  if (balance.isNegative()) return ZERO;
  return balance.greaterThan(target) ? target : balance;
}

/** Liquid cash that is not spoken for. Negative when buckets reserve more than there is. */
export function safeToSpend(liquidCash: DecimalInput, reserved: DecimalInput): Decimal {
  return toDecimal(liquidCash).minus(toDecimal(reserved));
}
