import { CATEGORY_INTENTS, type CategoryIntent } from '@/lib/enums';

const LABELS: Record<CategoryIntent, string> = {
  consumption: 'Everyday spending (flexible)',
  fixed_obligation: 'Fixed obligation',
  pass_through: 'Pass-through, paid back or passed on',
  forced_savings: 'Forced savings',
};

/** Choices for the category form, in the order the enum lists them. */
export const CATEGORY_INTENT_OPTIONS = CATEGORY_INTENTS.map((value) => ({
  value,
  label: LABELS[value],
}));

/** Pass-through and forced savings stay out of household burn; a template with no category counts. */
export function countsTowardBurn(intent: CategoryIntent | null): boolean {
  return intent !== 'pass_through' && intent !== 'forced_savings';
}
