import type { TransitionBeforeSwapEvent } from 'astro:transitions/client';
import { SETTINGS_INDEX_PATH } from '@/lib/settings/sections';
import { isNavPathActive } from './nav-path';
import { performLogout } from '@/lib/utils/client';

function observeDock(dock: HTMLElement, signal: AbortSignal): void {
  const updateDockHeight = () => {
    const height = dock.offsetHeight;
    if (height) document.documentElement.style.setProperty('--app-bottom-nav-h', `${height}px`);
    else document.documentElement.style.removeProperty('--app-bottom-nav-h');
  };
  const dockObserver = new ResizeObserver(updateDockHeight);
  dockObserver.observe(dock);
  signal.addEventListener(
    'abort',
    () => {
      dockObserver.disconnect();
      document.documentElement.style.removeProperty('--app-bottom-nav-h');
    },
    { once: true }
  );
  updateDockHeight();
}

export function initMobileNav(signal: AbortSignal): void {
  const root = document.querySelector<HTMLElement>('[data-mobile-nav]');
  const dock = root?.querySelector<HTMLElement>('[data-bottom-nav]');
  if (dock) observeDock(dock, signal);

  const sheet = root?.querySelector<HTMLDialogElement>('[data-more-sheet]');
  const openButton = root?.querySelector<HTMLButtonElement>('[data-more-open]');
  if (!sheet || !openButton) return;

  if (openButton.hasAttribute('data-restore-more-focus')) {
    openButton.removeAttribute('data-restore-more-focus');
    openButton.focus({ preventScroll: true });
  }

  openButton.addEventListener('click', () => sheet.showModal(), { signal });

  sheet.addEventListener(
    'click',
    (event) => {
      const target = event.target as Element | null;
      if (target?.closest('a[href]')) sheet.close();
    },
    { signal }
  );

  sheet.querySelector('[data-logout-button]')?.addEventListener(
    'click',
    async (event) => {
      event.preventDefault();
      await performLogout();
    },
    { signal }
  );

  // A soft navigation swaps the DOM; never carry an open modal (and its scroll lock) across it.
  document.addEventListener(
    'astro:before-swap',
    (event: TransitionBeforeSwapEvent) => {
      sheet.close();
      const settingsDestination = isNavPathActive(SETTINGS_INDEX_PATH, event.to.pathname);
      if (event.navigationType === 'traverse') {
        if (
          event.direction === 'back' &&
          !settingsDestination &&
          history.state?.returnToSettingsMore
        ) {
          event.newDocument
            .querySelector('[data-more-open]')
            ?.setAttribute('data-restore-more-focus', '');
        }
        return;
      }

      const returnToSettingsMore =
        settingsDestination && sheet.contains(event.sourceElement ?? null);
      if (returnToSettingsMore || history.state?.returnToSettingsMore) {
        history.replaceState({ ...history.state, returnToSettingsMore }, '');
      }
    },
    { signal }
  );
}
