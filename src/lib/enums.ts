import { picklist, type InferOutput } from 'valibot';
import { AVAILABLE_CURRENCIES } from '@/lib/constants/currency';

/**
 * Shared enum definitions using Valibot
 * These are the single source of truth for all enum values
 */

// Currency enum (shared across Category and Transaction)
export const currencyEnum = picklist(AVAILABLE_CURRENCIES);
export type Currency = InferOutput<typeof currencyEnum>;

export const transactionTypeEnum = picklist(['expense', 'income', 'transfer']);
export type TransactionType = InferOutput<typeof transactionTypeEnum>;

export const categoryTypeEnum = picklist(['expense', 'income']);
export type CategoryType = InferOutput<typeof categoryTypeEnum>;

// How a category's money counts toward household burn
export const CATEGORY_INTENTS = [
  'consumption',
  'fixed_obligation',
  'pass_through',
  'forced_savings',
] as const;
export const categoryIntentEnum = picklist(CATEGORY_INTENTS);
export type CategoryIntent = InferOutput<typeof categoryIntentEnum>;
export const DEFAULT_CATEGORY_INTENT: CategoryIntent = 'consumption';

export const recurringTemplateStatusEnum = picklist(['active', 'paused', 'completed', 'cancelled']);
export type RecurringTemplateStatus = InferOutput<typeof recurringTemplateStatusEnum>;

export const recurringOccurrenceStatusEnum = picklist(['pending', 'confirmed', 'skipped']);
export type RecurringOccurrenceStatus = InferOutput<typeof recurringOccurrenceStatusEnum>;
