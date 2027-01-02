/**
 * Shared ActionBar button presets.
 *
 * Reuse these classes for toolbar/action-row buttons instead of duplicating inline strings.
 *
 * `min-h-11 min-w-11` enforces a 44x44px minimum touch target:
 * - keeps buttons accessible on mobile
 * - prevents `button-sm` from shrinking tap targets too far
 * - keeps icon-only and icon+label buttons visually aligned
 */
export const ghostBtn =
  'button button-ghost button-sm md:button-md min-h-11 min-w-11 gap-1 md:gap-2 rounded-lg md:rounded-xl text-ink/70 hover:text-ink hover:bg-surface-raised px-2 md:px-4';

export const accentGhostBtn =
  'button button-ghost button-sm md:button-md min-h-11 min-w-11 gap-1 md:gap-2 rounded-lg md:rounded-xl text-accent hover:text-accent hover:bg-accent/10 active:bg-accent active:text-on-accent px-2 md:px-4 font-semibold';

export const panelActionBtn =
  'button button-ghost flex h-auto min-h-11 flex-col justify-start gap-1 rounded-xl bg-surface-raised px-0.5 py-2.5 text-sm font-semibold';
export const panelActionGrid = 'grid gap-2 @max-[17rem]:grid-cols-2 @max-[10rem]:grid-cols-1';
