import { performLogout } from '@/lib/utils/client';
import { claimOverlayEntry } from '@/lib/ui/overlay-history.client';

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

function canClaimMoreHistoryEntry(): boolean {
  const navigation = window.navigation;
  const entry = navigation?.currentEntry;
  // Pushing an overlay would erase a real page that is still ahead in Forward history.
  return (
    !!entry &&
    !navigation.entries().some(({ index, url }) => index > entry.index && url !== entry.url)
  );
}

export function initMobileNav(signal: AbortSignal): void {
  const root = document.querySelector<HTMLElement>('[data-mobile-nav]');
  const dock = root?.querySelector<HTMLElement>('[data-bottom-nav]');
  if (dock) observeDock(dock, signal);

  const sheet = root?.querySelector<HTMLDialogElement>('[data-more-sheet]');
  const openButton = root?.querySelector<HTMLButtonElement>('[data-more-open]');
  if (!sheet || !openButton) return;

  let releaseHistoryEntry: (() => void) | undefined;
  const release = () => {
    releaseHistoryEntry?.();
    releaseHistoryEntry = undefined;
  };
  openButton.addEventListener(
    'click',
    () => {
      sheet.showModal();
      if (canClaimMoreHistoryEntry()) releaseHistoryEntry = claimOverlayEntry(() => sheet.close());
    },
    { signal }
  );
  window.navigation?.addEventListener(
    'navigate',
    (event) => {
      const current = window.navigation.currentEntry;
      if (
        sheet.open &&
        !releaseHistoryEntry &&
        current &&
        event.cancelable &&
        event.navigationType === 'traverse' &&
        event.destination.index < current.index
      ) {
        event.preventDefault();
        sheet.close();
      }
    },
    { signal }
  );
  sheet.addEventListener('close', release, { signal });
  signal.addEventListener('abort', release, { once: true });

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
