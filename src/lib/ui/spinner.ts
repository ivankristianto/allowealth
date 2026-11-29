const SPINNER_SIZES = {
  xs: 'size-4',
  sm: 'size-5',
  md: 'size-6',
  lg: 'size-7',
} as const;

export type SpinnerSize = keyof typeof SPINNER_SIZES;

/** Ring spinner classes. It holds still for users who prefer reduced motion. */
export function spinnerClass(size: SpinnerSize = 'md'): string {
  return `inline-block ${SPINNER_SIZES[size]} shrink-0 rounded-full border-2 border-current border-r-transparent align-middle motion-safe:animate-spin`;
}
