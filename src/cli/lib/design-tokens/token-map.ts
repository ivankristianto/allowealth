// Legacy (DaisyUI-era) names and their Allowealth replacements. DESIGN.md documents the same table.

/** Colour names that rename the same way after any utility prefix. */
export const COLOR_RENAMES: Readonly<Record<string, string>> = {
  'base-100': 'surface',
  'base-content': 'ink',
  neutral: 'ink-muted',
  'neutral-content': 'on-ink-muted',
  'primary-content': 'on-primary',
  secondary: 'primary',
  'secondary-content': 'on-primary',
  'accent-content': 'on-accent',
  'info-content': 'on-info',
  'success-content': 'on-success',
  'warning-content': 'on-warning',
  error: 'danger',
  'error-content': 'on-danger',
};

/** base-200 and base-300 served as both fills and lines; the new names say which. */
export const FILL_RENAMES: Readonly<Record<string, string>> = {
  'base-200': 'surface-raised',
  'base-300': 'surface-strong',
};

export const LINE_RENAMES: Readonly<Record<string, string>> = {
  'base-200': 'edge-subtle',
  'base-300': 'edge',
};

/** Utilities that paint an area. Every other colour utility draws a line or a glyph. */
export const FILL_PREFIXES = [
  'bg',
  'from',
  'via',
  'to',
  'fill',
  'shadow',
  'inset-shadow',
  'ring-offset',
  'accent',
  'caret',
] as const;

export const LINE_PREFIXES = [
  'text',
  'border',
  'border-x',
  'border-y',
  'border-t',
  'border-r',
  'border-b',
  'border-l',
  'border-s',
  'border-e',
  'divide',
  'ring',
  'inset-ring',
  'outline',
  'stroke',
  'decoration',
  'placeholder',
] as const;

/** Component and helper classes (bare `btn` is handled separately). */
export const COMPONENT_RENAMES: Readonly<Record<string, string>> = {
  'btn-primary': 'button-primary',
  'btn-secondary': 'button-primary',
  'btn-accent': 'button-accent',
  'btn-success': 'button-success',
  'btn-warning': 'button-warning',
  'btn-error': 'button-danger',
  'btn-ghost': 'button-ghost',
  'btn-outline': 'button-outline',
  'btn-active': 'button-active',
  'btn-disabled': 'button-disabled',
  'btn-square': 'button-square',
  'btn-circle': 'button-circle',
  'btn-wide': 'button-wide',
  'btn-xs': 'button-xs',
  'btn-sm': 'button-sm',
  'btn-md': 'button-md',
  'btn-lg': 'button-lg',
  'btn-xl': 'button-xl',
  'badge-secondary': 'badge-primary',
  'badge-neutral': 'badge-muted',
  'badge-error': 'badge-danger',
  'alert-error': 'alert-danger',
  'alert-soft': 'alert-subtle',
  'input-error': 'input-invalid',
  'select-error': 'select-invalid',
  'card-body': 'card-section',
  'card-title': 'card-heading',
  'card-actions': 'card-footer',
  'modal-box': 'modal-body',
  'modal-action': 'modal-footer',
  'link-hover': 'link-quiet',
  'table-zebra': 'table-striped',
  'shadow-premium': 'shadow-card',
  'shadow-premium-lg': 'shadow-overlay',
  'label-premium': 'label-caps',
};

/** CSS custom properties, matched as whole names. */
export const CUSTOM_PROPERTY_RENAMES: Readonly<Record<string, string>> = {
  '--color-base-100': '--color-surface',
  '--color-base-200': '--color-surface-raised',
  '--color-base-300': '--color-edge',
  '--color-base-content': '--color-ink',
  '--color-neutral': '--color-ink-muted',
  '--color-neutral-content': '--color-on-ink-muted',
  '--color-primary-content': '--color-on-primary',
  '--color-secondary': '--color-primary',
  '--color-secondary-content': '--color-on-primary',
  '--color-accent-content': '--color-on-accent',
  '--color-info-content': '--color-on-info',
  '--color-success-content': '--color-on-success',
  '--color-warning-content': '--color-on-warning',
  '--color-error': '--color-danger',
  '--color-error-content': '--color-on-danger',
  '--color-error-hover': '--color-danger-hover',
  '--color-error-light': '--color-danger-light',
  '--shadow-premium': '--shadow-card',
  '--shadow-premium-lg': '--shadow-overlay',
  '--card-shadow': '--shadow-card',
};

/** Custom-property prefixes renamed wholesale (`--btn-bg` becomes `--button-bg`). */
export const CUSTOM_PROPERTY_PREFIX_RENAMES: Readonly<Record<string, string>> = {
  '--btn-': '--button-',
};
