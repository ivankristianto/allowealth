export const APP_GUTTER_CLASS = 'px-4 lg:px-6';

export function appContainerClass(fullWidth = false): string {
  return fullWidth ? 'w-full' : 'mx-auto w-full max-w-7xl';
}
