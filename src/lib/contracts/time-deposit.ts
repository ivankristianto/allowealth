import { check, forward, nullish, object, picklist, pipe, type InferOutput } from 'valibot';
import { isoDateSchema } from '@/lib/contracts/fire-analytics';
import { idSchema, ratePctSchema } from '@/lib/contracts/schedule';
import { positiveAmountSchema } from '@/lib/validation/amount';

export const DEPOSIT_FREQUENCIES = ['at_maturity', 'monthly'] as const;
export type DepositFrequency = (typeof DEPOSIT_FREQUENCIES)[number];

export const DEPOSIT_TERM_MONTHS = [1, 3, 6, 12] as const;

const depositTermsFields = object({
  coupon_rate_pct: ratePctSchema,
  purchase_date: isoDateSchema,
  maturity_date: isoDateSchema,
  frequency: picklist(DEPOSIT_FREQUENCIES),
  payout_account_id: nullish(idSchema('account')),
});

export const depositTermsSchema = pipe(
  depositTermsFields,
  forward(
    check(
      (input: InferOutput<typeof depositTermsFields>) => input.maturity_date > input.purchase_date,
      'The deposit must mature after the day it is placed'
    ),
    ['maturity_date']
  )
);
export type DepositTermsInput = InferOutput<typeof depositTermsSchema>;

const maturityInterestSchema = object({
  amount: positiveAmountSchema('Interest'),
  landing_account_id: idSchema('account'),
  category_id: idSchema('category'),
});

export const rolloverDepositSchema = object({
  maturity_date: isoDateSchema,
  coupon_rate_pct: ratePctSchema,
  interest: nullish(maturityInterestSchema),
});
export type RolloverDepositInput = InferOutput<typeof rolloverDepositSchema>;

export const closeDepositSchema = object({
  landing_account_id: idSchema('account'),
  interest: nullish(
    object({
      amount: positiveAmountSchema('Interest'),
      category_id: idSchema('category'),
    })
  ),
});
export type CloseDepositInput = InferOutput<typeof closeDepositSchema>;

export interface DepositTerm {
  account_id: string;
  rate_pct: string;
  frequency: string;
  purchase_date: string;
  maturity_date: string;
  days_left: number;
  matured: boolean;
  maturity_interest: string | null;
  interest_open: boolean;
  payout_account_id: string | null;
}
