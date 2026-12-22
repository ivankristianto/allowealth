/**
 * A data table that screen readers always get and sighted users can open: collapsed it is
 * `sr-only`, opened it takes the classes in its scroller's `data-shown-class`.
 */
import { onPageReady } from '@/lib/page-lifecycle.client';

export function setTableShown(disclosure: HTMLElement, shown: boolean): void {
  const toggle = disclosure.querySelector<HTMLElement>('[data-table-toggle]');
  const panel = disclosure.querySelector<HTMLElement>('[data-table-panel]');
  const scroll = disclosure.querySelector<HTMLElement>('[data-table-scroll]');
  const table = scroll?.querySelector('table');
  if (!toggle || !panel || !scroll || !table) return;

  toggle.setAttribute('aria-expanded', String(shown));
  table.className = shown ? (scroll.dataset.shownClass ?? '') : 'sr-only';
  panel.classList.toggle('border-t', shown);
  panel.classList.toggle('border-edge', shown);
  // Collapsed, the box must not scroll: a scrollable box is a keyboard stop, and this one
  // would be an invisible one of no height.
  scroll.classList.toggle('overflow-x-auto', shown);
  scroll.classList.toggle('overflow-hidden', !shown);
  if (shown) {
    scroll.setAttribute('tabindex', '0');
    scroll.setAttribute('role', 'region');
    scroll.setAttribute('aria-label', table.getAttribute('aria-label') ?? 'Table');
    document.dispatchEvent(new CustomEvent('scroll-hints:reinit'));
  } else {
    scroll.scrollLeft = 0;
    for (const name of ['tabindex', 'role', 'aria-label']) scroll.removeAttribute(name);
  }
}

function keepScrollCueBesidePinnedColumn(disclosure: HTMLElement, signal: AbortSignal): void {
  const panel = disclosure.querySelector<HTMLElement>('[data-table-panel]');
  const pinned = panel?.querySelector<HTMLElement>('thead th');
  if (!panel || !pinned) return;
  const observer = new ResizeObserver(() => {
    panel.style.setProperty('--scroll-hint-left', `${pinned.offsetWidth}px`);
  });
  observer.observe(pinned);
  signal.addEventListener('abort', () => observer.disconnect(), { once: true });
}

onPageReady((signal) => {
  for (const disclosure of document.querySelectorAll<HTMLElement>('[data-table-disclosure]')) {
    keepScrollCueBesidePinnedColumn(disclosure, signal);
    disclosure.querySelector('[data-table-toggle]')?.addEventListener('click', (event) => {
      const toggle = event.currentTarget as HTMLElement;
      setTableShown(disclosure, toggle.getAttribute('aria-expanded') !== 'true');
    });
  }
});
