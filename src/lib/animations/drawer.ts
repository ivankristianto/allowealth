import { easings } from '../animation-utils';

export const DRAWER_ANIMATION_CONFIG = {
  enter: {
    duration: 0.25,
    ease: easings.default,
  },
  exit: {
    duration: 0.18,
    ease: easings.default,
  },
} as const;
