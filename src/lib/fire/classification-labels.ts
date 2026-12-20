/**
 * Choices in the FIRE report's classification check. Shorter than the category form's labels so
 * the longest fits its select on a phone; the current choice says that saving it keeps the row.
 */
import type { ExplicitAccountType } from '@/lib/constants/account-categories';
import { CATEGORY_INTENTS, type CategoryIntent } from '@/lib/enums';

const INTENT_LABELS: Record<CategoryIntent, string> = {
  consumption: 'Everyday spending, keep as is',
  fixed_obligation: 'Fixed obligation',
  pass_through: 'Paid back or passed on',
  forced_savings: 'Forced savings',
};

const ACCOUNT_TYPE_LABELS: Record<'other' | ExplicitAccountType, string> = {
  other: 'Other, keep as is',
  gold: 'Gold',
  insurance_cash_value: 'Insurance cash value',
  retirement: 'Retirement',
};

export const CHECK_INTENT_OPTIONS = CATEGORY_INTENTS.map((value) => ({
  value,
  label: INTENT_LABELS[value],
}));

export const CHECK_ACCOUNT_TYPE_OPTIONS = (
  Object.keys(ACCOUNT_TYPE_LABELS) as Array<keyof typeof ACCOUNT_TYPE_LABELS>
).map((value) => ({ value, label: ACCOUNT_TYPE_LABELS[value] }));

/** Longest label that fits the select at 390px with the Save button beside it. */
export const MAX_CHECK_LABEL_LENGTH = 30;

/** Rows shown before "Show N more"; a list one longer than this is shown whole. */
export const VISIBLE_CHECK_ROWS = 3;

export function splitCheckRows<T>(rows: readonly T[]): { shown: T[]; more: T[] } {
  return rows.length > VISIBLE_CHECK_ROWS + 1
    ? { shown: rows.slice(0, VISIBLE_CHECK_ROWS), more: rows.slice(VISIBLE_CHECK_ROWS) }
    : { shown: [...rows], more: [] };
}

/** What a row shows beside its name; a note puts the figure on its own line with the note. */
export interface CheckRowView {
  id: string;
  name: string;
  figure: string;
  note: string | null;
}
