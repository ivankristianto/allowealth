/**
 * Supported Category Icons
 *
 * This is the single source of truth for icons that can be used for categories.
 * These icons are supported in:
 * - CategoryIcon component (renders any Lucide icon)
 * - BudgetCard component (iconMap for budget display)
 * - CategoryModal component (icon picker dropdown)
 *
 * Icon names are in kebab-case (lowercase with dashes) as stored in the database.
 * Create and update accept only these values; categoryIconRegistry.ts maps each to its
 * Lucide component and fails typecheck when the two lists differ.
 *
 * When adding an icon, add it here and to the registry.
 *
 * @see https://lucide.dev/icons for available icons
 */

export interface CategoryIconOption {
  /** Kebab-case icon name (stored in database) */
  value: string;
  /** Display label for the dropdown */
  label: string;
  /** Category grouping for better UX */
  group: 'expense' | 'income' | 'general';
}

/**
 * Supported icons organized by category type
 */
export const SUPPORTED_CATEGORY_ICONS = [
  // Expense - Housing & Home
  { value: 'house', label: 'House', group: 'expense' },
  { value: 'home', label: 'Home', group: 'expense' },
  { value: 'hammer', label: 'Hammer (Renovation)', group: 'expense' },

  // Expense - Food & Groceries
  { value: 'shopping-cart', label: 'Shopping Cart', group: 'expense' },
  { value: 'shopping-basket', label: 'Shopping Basket', group: 'expense' },
  { value: 'utensils', label: 'Utensils (Dining)', group: 'expense' },

  // Expense - Transportation
  { value: 'car', label: 'Car', group: 'expense' },
  { value: 'plane', label: 'Plane (Travel)', group: 'expense' },

  // Expense - Entertainment
  { value: 'film', label: 'Film (Entertainment)', group: 'expense' },
  { value: 'smile', label: 'Smile (Entertainment)', group: 'expense' },
  { value: 'tv', label: 'TV (Entertainment)', group: 'expense' },

  // Expense - Utilities & Bills
  { value: 'zap', label: 'Zap (Utilities)', group: 'expense' },
  { value: 'shield', label: 'Shield (Insurance)', group: 'expense' },

  // Expense - Work & Business
  { value: 'briefcase', label: 'Briefcase (Work)', group: 'expense' },
  { value: 'user', label: 'User (Personal)', group: 'expense' },
  { value: 'users', label: 'Users (Family/Staff)', group: 'expense' },

  // Expense - Health & Education
  { value: 'heart', label: 'Heart (Health/Family)', group: 'expense' },
  { value: 'heart-pulse', label: 'Heart Pulse (Health)', group: 'expense' },
  { value: 'graduation-cap', label: 'Graduation Cap (Education)', group: 'expense' },

  // Expense - Shopping & Gifts
  { value: 'shirt', label: 'Shirt (Clothing)', group: 'expense' },
  { value: 'gift', label: 'Gift', group: 'expense' },
  { value: 'package', label: 'Package (Misc)', group: 'expense' },

  // Expense - Financial
  { value: 'wallet', label: 'Wallet', group: 'expense' },
  { value: 'repeat', label: 'Repeat (Recurring)', group: 'expense' },

  // Income icons
  { value: 'banknote', label: 'Banknote (Income)', group: 'income' },
  { value: 'trending-up', label: 'Trending Up (Investment)', group: 'income' },
  { value: 'circle-dollar-sign', label: 'Dollar Sign', group: 'income' },

  // General/Default
  { value: 'tag', label: 'Tag (Default)', group: 'general' },
  { value: 'circle-dot', label: 'Circle Dot', group: 'general' },
  { value: 'piggy-bank', label: 'Piggy Bank (Savings)', group: 'general' },
] as const satisfies readonly CategoryIconOption[];

export type CategoryIconKey = (typeof SUPPORTED_CATEGORY_ICONS)[number]['value'];

export const DEFAULT_CATEGORY_ICON: CategoryIconKey = 'tag';

/** Every value create and update accept, in picker order. */
export const CATEGORY_ICON_KEYS: readonly CategoryIconKey[] = SUPPORTED_CATEGORY_ICONS.map(
  (icon) => icon.value
);

const ICON_KEYS = new Set<string>(CATEGORY_ICON_KEYS);

export function isCategoryIconKey(value: unknown): value is CategoryIconKey {
  return typeof value === 'string' && ICON_KEYS.has(value);
}

/** Lowercase kebab-case form of an icon name, so 'TrendingUp' and 'shopping_basket' match keys. */
export function normalizeCategoryIconName(iconName: string): string {
  return iconName
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[\s_]+/g, '-')
    .toLowerCase();
}

/** The icon key to render and preselect: a value outside the list (left from before validation) gets the default. */
export function resolveCategoryIcon(stored: string | null | undefined): CategoryIconKey {
  const key = stored ? normalizeCategoryIconName(stored) : '';
  return isCategoryIconKey(key) ? key : DEFAULT_CATEGORY_ICON;
}

/**
 * Get icon options filtered by category type
 */
export function getIconOptionsForType(type: 'expense' | 'income'): CategoryIconOption[] {
  // Include type-specific icons plus general icons
  return SUPPORTED_CATEGORY_ICONS.filter((icon) => icon.group === type || icon.group === 'general');
}

/**
 * Get all icon options (for when type is not known)
 */
export function getAllIconOptions(): readonly CategoryIconOption[] {
  return SUPPORTED_CATEGORY_ICONS;
}

/**
 * Get default icon for a category type
 */
export function getDefaultIconForType(type: 'expense' | 'income'): CategoryIconKey {
  return type === 'expense' ? 'tag' : 'banknote';
}
