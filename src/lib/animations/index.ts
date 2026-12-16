/**
 * Animations Module Barrel Export
 *
 * Provides a single entry point for importing all animation configurations.
 * Use this for cleaner imports when working with multiple animation types.
 *
 * @example
 * // Instead of:
 * import { TOAST_ANIMATION_CONFIG } from '@/lib/animations/toast';
 * import { DRAWER_ANIMATION_CONFIG } from '@/lib/animations/drawer';
 *
 * // You can use:
 * import { TOAST_ANIMATION_CONFIG, DRAWER_ANIMATION_CONFIG } from '@/lib/animations';
 *
 * @module animations
 */

export { TOAST_ANIMATION_CONFIG } from './toast';

// Centralized animation utilities (from ../animation-utils.ts)
// Re-export general-purpose animation configurations
export {
  springs,
  durations,
  easings,
  presets,
  buttonAnimations,
  stagger,
  components,
  scroll,
  page,
  gestures,
  animateList,
} from '../animation-utils';
export type {
  SpringConfig,
  AnimationKeyframes,
  AnimationPreset,
  ComponentAnimation,
} from '../animation-utils';

export { DRAWER_ANIMATION_CONFIG } from './drawer';
