/**
 * A data table that screen readers always get and sighted users can open: collapsed it is
 * `sr-only`, opened it takes the classes in `data-shown-class` and scrolls sideways if it must.
 */
import { onPageReady } from '@/lib/page-lifecycle.client';

const SHOWN_CLASS = 'table w-full min-w-max';

export function setTableShown(disclosure: HTMLElement, shown: boolean): void {
  const toggle = disclosure.querySelector<HTMLElement>('[data-table-toggle]');
  const scroll = disclosure.querySelector<HTMLElement>('[data-table-scroll]');
  const table = scroll?.querySelector('table');
  if (!toggle || !scroll || !table) return;

  toggle.setAttribute('aria-expanded', String(shown));
  table.className = shown ? SHOWN_CLASS : 'sr-only';
  scroll.className = shown ? 'overflow-x-auto border-t border-edge' : '';
  if (shown) {
    scroll.setAttribute('tabindex', '0');
    scroll.setAttribute('role', 'region');
    scroll.setAttribute('aria-label', table.getAttribute('aria-label') ?? 'Table');
  } else {
    for (const name of ['tabindex', 'role', 'aria-label']) scroll.removeAttribute(name);
  }
}

onPageReady(() => {
  for (const disclosure of document.querySelectorAll<HTMLElement>('[data-table-disclosure]')) {
    disclosure.querySelector('[data-table-toggle]')?.addEventListener('click', (event) => {
      const toggle = event.currentTarget as HTMLElement;
      setTableShown(disclosure, toggle.getAttribute('aria-expanded') !== 'true');
    });
  }
});
