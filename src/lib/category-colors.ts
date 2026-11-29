// Category colours are stored in the database and the API as the DaisyUI-era class names
// below. They stay as opaque keys; this module is the one place that turns them into classes.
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

const OPTION_BY_KEY = new Map<string, CategoryColorOption>(
  CATEGORY_COLOR_OPTIONS.map((option) => [option.key, option])
);

export function isCategoryColorKey(value: string): value is CategoryColorKey {
  return OPTION_BY_KEY.has(value);
}

const FG_BY_BG = new Map<string, string>(
  CATEGORY_COLOR_OPTIONS.map((option) => [option.bg, option.fg])
);

/**
 * Background and text classes for a stored key. Any other value is used as the background
 * as given, with the matching on-colour text when its first bg- class is a theme colour.
 */
export function categoryColorClasses(stored: string | null | undefined): {
  bg: string;
  fg: string;
} {
  const value = stored?.trim() ?? '';
  const option = OPTION_BY_KEY.get(value);
  if (option) return { bg: option.bg, fg: option.fg };

  const firstBg = value
    .split(/\s+/)
    .find((className) => className.startsWith('bg-'))
    ?.split('/')[0];
  return { bg: value, fg: (firstBg && FG_BY_BG.get(firstBg)) || 'text-ink' };
}

/** Every background class a stored colour can map to, for swapping one for another. */
export const CATEGORY_BG_CLASSES: readonly string[] = [
  ...new Set(CATEGORY_COLOR_OPTIONS.map((option) => option.bg)),
];

export function categoryColorLabel(stored: string): string {
  return OPTION_BY_KEY.get(stored)?.label ?? stored;
}

/** The CSS colour variable behind a stored key or a theme bg- class, for tints built with color-mix(). */
export function categoryColorVar(stored: string | null | undefined): string {
  const bg = categoryColorClasses(stored).bg.split(/\s+/)[0]?.split('/')[0] ?? '';
  // Stored colours are free text and this lands in a style attribute: allow only plain bg- names
  return /^bg-[a-z0-9-]+$/.test(bg) ? `var(--color-${bg.slice('bg-'.length)})` : 'transparent';
}
