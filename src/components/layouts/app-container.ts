export const APP_GUTTER_CLASS = 'px-[max(1rem,var(--app-safe-left),var(--app-safe-right))] lg:px-6';

export function appContainerClass(fullWidth = false): string {
  return fullWidth ? 'w-full' : 'mx-auto w-full max-w-7xl';
}
