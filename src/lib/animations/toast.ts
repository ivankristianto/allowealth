import { easings } from '../animation-utils';

export const TOAST_ANIMATION_CONFIG = {
  enter: {
    duration: 0.18,
    ease: easings.default,
  },
  exit: {
    duration: 0.14,
    ease: easings.default,
  },
} as const;
