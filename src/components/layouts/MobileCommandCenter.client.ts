import { performLogout } from '@/lib/utils/client';

/** Opens the More sheet, closes it before a link navigates, and signs out. */
export function initMobileNav(signal: AbortSignal): void {
  const root = document.querySelector<HTMLElement>('[data-mobile-nav]');
  const dock = root?.querySelector<HTMLElement>('[data-bottom-nav]');
  const sheet = root?.querySelector<HTMLDialogElement>('[data-more-sheet]');
  const openButton = root?.querySelector<HTMLButtonElement>('[data-more-open]');
  if (!dock || !sheet || !openButton) return;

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
  document.addEventListener('astro:before-swap', () => sheet.close(), { signal });
}
