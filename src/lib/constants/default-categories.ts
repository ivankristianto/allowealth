/**
 * Default expense categories for onboarding.
 * Created automatically when a new user goes through the onboarding wizard
 * and has no expense categories yet.
 */
import { CATEGORY_COLORS, type CategoryColorKey } from '@/lib/category-colors';
import type { CategoryIconKey } from '@/lib/utils/supportedCategoryIcons';

export const DEFAULT_EXPENSE_CATEGORIES = [
  { name: 'Food & Groceries', icon: 'utensils', color: CATEGORY_COLORS.amber, budgetPercent: 20 },
  { name: 'Housing', icon: 'home', color: CATEGORY_COLORS.slateDark, budgetPercent: 30 },
  { name: 'Transportation', icon: 'car', color: CATEGORY_COLORS.forest, budgetPercent: 10 },
  { name: 'Utilities', icon: 'zap', color: CATEGORY_COLORS.slate, budgetPercent: 5 },
  { name: 'Entertainment', icon: 'tv', color: CATEGORY_COLORS.sky, budgetPercent: 5 },
  { name: 'Savings', icon: 'piggy-bank', color: CATEGORY_COLORS.emerald, budgetPercent: 15 },
  { name: 'Health', icon: 'heart-pulse', color: CATEGORY_COLORS.rose, budgetPercent: 5 },
  { name: 'Personal', icon: 'user', color: CATEGORY_COLORS.gray, budgetPercent: 10 },
] as const satisfies readonly {
  name: string;
  icon: CategoryIconKey;
  color: CategoryColorKey;
  budgetPercent: number;
}[];

export type DefaultExpenseCategory = (typeof DEFAULT_EXPENSE_CATEGORIES)[number];
