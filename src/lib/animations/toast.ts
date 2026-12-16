import { easings } from '../animation-utils';

export const TOAST_ANIMATION_CONFIG = {
  enter: {
    options: { duration: 0.18, ease: easings.default },
  },
  exit: {
    options: { duration: 0.14, ease: easings.default },
  },
} as const;
