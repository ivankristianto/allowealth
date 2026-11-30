// Category colours are stored in the database and the API as the DaisyUI-era class names
// below. They stay as opaque keys; this module is the one place that turns them into classes,
// and its key list is the one create and update validate against.
// The design-token codemod and guard skip this file (see DESIGN.md section 8).

export const CATEGORY_COLORS = {
  slateDark: 'bg-primary',
  slate: 'bg-secondary',
  forest: 'bg-accent',
  gray: 'bg-neutral',
  emerald: 'bg-success',
  amber: 'bg-warning',
  rose: 'bg-error',
  sky: 'bg-info',
} as const;

export type CategoryColorKey = (typeof CATEGORY_COLORS)[keyof typeof CATEGORY_COLORS];

export const DEFAULT_CATEGORY_COLOR: CategoryColorKey = CATEGORY_COLORS.gray;

interface CategoryColorOption {
  key: CategoryColorKey;
  label: string;
  bg: string;
  fg: string;
  /** Fixed chart colour; does not follow the theme. */
  hex: string;
}

export const CATEGORY_COLOR_OPTIONS: readonly CategoryColorOption[] = [
  {
    key: 'bg-primary',
    label: 'Slate Dark',
    bg: 'bg-primary',
    fg: 'text-on-primary',
    hex: '#570df8',
  },
  { key: 'bg-secondary', label: 'Slate', bg: 'bg-primary', fg: 'text-on-primary', hex: '#f000b8' },
  {
    key: 'bg-accent',
    label: 'Forest Green',
    bg: 'bg-accent',
    fg: 'text-on-accent',
    hex: '#37cdbe',
  },
  { key: 'bg-neutral', label: 'Gray', bg: 'bg-ink-muted', fg: 'text-on-ink-muted', hex: '#3d4451' },
  { key: 'bg-success', label: 'Emerald', bg: 'bg-success', fg: 'text-on-success', hex: '#36d399' },
  { key: 'bg-warning', label: 'Amber', bg: 'bg-warning', fg: 'text-on-warning', hex: '#fbbd23' },
  { key: 'bg-error', label: 'Rose', bg: 'bg-danger', fg: 'text-on-danger', hex: '#f87272' },
  { key: 'bg-info', label: 'Sky Blue', bg: 'bg-info', fg: 'text-on-info', hex: '#3abff8' },
];

const OPTION_BY_KEY = Object.fromEntries(
  CATEGORY_COLOR_OPTIONS.map((option) => [option.key, option])
) as Record<CategoryColorKey, CategoryColorOption>;

/** Every value create and update accept, in picker order. */
export const CATEGORY_COLOR_KEYS: readonly CategoryColorKey[] = CATEGORY_COLOR_OPTIONS.map(
  (option) => option.key
);

export function isCategoryColorKey(value: unknown): value is CategoryColorKey {
  return typeof value === 'string' && Object.hasOwn(OPTION_BY_KEY, value);
}

/** The stored key to render: a value outside the list (left from before validation) gets the default. */
export function resolveCategoryColor(stored: string | null | undefined): CategoryColorKey {
  return isCategoryColorKey(stored) ? stored : DEFAULT_CATEGORY_COLOR;
}

/** Placeholder background for a transaction without a category. Never stored. */
export const UNCATEGORIZED_BG = 'bg-surface-strong';

/** Background and text classes for a stored key, or for the uncategorized placeholder. */
export function categoryColorClasses(stored: string | null | undefined): {
  bg: string;
  fg: string;
} {
  if (stored === UNCATEGORIZED_BG) return { bg: UNCATEGORIZED_BG, fg: 'text-ink' };
  const { bg, fg } = OPTION_BY_KEY[resolveCategoryColor(stored)];
  return { bg, fg };
}

/** Every background class a stored colour can map to, for swapping one for another. */
export const CATEGORY_BG_CLASSES: readonly string[] = [
  ...new Set(CATEGORY_COLOR_OPTIONS.map((option) => option.bg)),
];

export function categoryColorLabel(stored: string | null | undefined): string {
  return OPTION_BY_KEY[resolveCategoryColor(stored)].label;
}

/** The CSS colour variable behind a stored key, for tints built with color-mix(). */
export function categoryColorVar(stored: string | null | undefined): string {
  return `var(--color-${categoryColorClasses(stored).bg.slice('bg-'.length)})`;
}
