import { animate } from 'motion/mini';
import { easings } from '../animation-utils';

const stopFades = new WeakMap<HTMLElement, () => void>();

/** Fades updated content without taking over future loading styles. */
export function fadeUpdatedRegion(region: HTMLElement, duration = 0.15): void {
  stopFades.get(region)?.();

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  if (motion.matches) {
    region.style.removeProperty('opacity');
    return;
  }
  const fade = animate(region, { opacity: [0.65, 1] }, { duration, ease: easings.default });

  const onChange = () => {
    if (motion.matches) fade.complete();
  };
  const finish = () => {
    busyObserver.disconnect();
    motion.removeEventListener('change', onChange);
    if (stopFades.get(region) !== stop) return;
    stopFades.delete(region);
    // Let the next load's inert styling control opacity.
    region.style.removeProperty('opacity');
  };
  const stop = () => {
    fade.cancel();
    finish();
  };
  const busyObserver = new MutationObserver(() => {
    if (region.inert) stop();
  });
  busyObserver.observe(region, { attributeFilter: ['inert'] });
  stopFades.set(region, stop);
  motion.addEventListener('change', onChange);
  void fade.finished.then(finish);
}
