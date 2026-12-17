/**
 * ScrollHint – creates gradient overlay elements on .table-scroll-hint
 * wrappers and toggles their visibility based on horizontal scroll position.
 *
 * Pseudo-elements can't reliably paint above composited scroll containers,
 * so we inject real DOM overlay divs instead. CSS classes for the overlays
 * are defined in globals.css (.scroll-hint-fade, -left, -right).
 *
 * The wrapper must contain a child with the class .overflow-x-auto
 * (the actual horizontally-scrollable element).
 */

const activeHints = new Map<HTMLElement, () => void>();

function getFade(hint: HTMLElement, direction: 'left' | 'right'): HTMLElement {
  const className = `scroll-hint-fade-${direction}`;
  const existing = hint.querySelector<HTMLElement>(`:scope > .${className}`);
  if (existing) return existing;
  const fade = document.createElement('div');
  fade.className = `scroll-hint-fade ${className}`;
  fade.setAttribute('aria-hidden', 'true');
  hint.appendChild(fade);
  return fade;
}

function initScrollHints() {
  for (const [hint, cleanup] of activeHints) {
    if (hint.isConnected) continue;
    cleanup();
    activeHints.delete(hint);
  }

  document.querySelectorAll<HTMLElement>('.table-scroll-hint').forEach((hint) => {
    if (activeHints.has(hint)) return;

    const scroller = hint.querySelector<HTMLElement>('.overflow-x-auto');
    if (!scroller) return;

    const left = getFade(hint, 'left');
    const right = getFade(hint, 'right');

    function update() {
      if (!scroller) return;
      const { scrollLeft, scrollWidth, clientWidth } = scroller;
      left.style.opacity = scrollLeft > 0 ? '1' : '0';
      right.style.opacity = scrollLeft + clientWidth < scrollWidth - 1 ? '1' : '0';
    }

    update();
    scroller.addEventListener('scroll', update, { passive: true });

    const observer = new ResizeObserver(update);
    observer.observe(scroller);
    activeHints.set(hint, () => {
      observer.disconnect();
      scroller.removeEventListener('scroll', update);
    });
  });
}

/** Disconnect all ResizeObservers (called before page swap). */
function cleanupObservers() {
  for (const cleanup of activeHints.values()) cleanup();
  activeHints.clear();
}

document.addEventListener('DOMContentLoaded', initScrollHints);
document.addEventListener('astro:page-load', initScrollHints);
// Re-init after HTML partial refresh (e.g., budget table sort/filter)
document.addEventListener('budget-content-updated', initScrollHints);
document.addEventListener('scroll-hints:reinit', initScrollHints);
// Disconnect observers before Astro page transitions
document.addEventListener('astro:before-swap', cleanupObservers);
