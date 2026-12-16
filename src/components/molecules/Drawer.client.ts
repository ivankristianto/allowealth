import { animate } from 'motion/mini';
import { DRAWER_ANIMATION_CONFIG } from '@/lib/animations';
import { SwipeGesture } from '@/lib/gestures/swipe';
import { claimOverlayEntry, initOverlayHistory } from '@/lib/ui/overlay-history.client';

const initializedDrawers = new WeakSet<HTMLElement>();

function initDrawer(drawerElement: Element): void {
  if (!(drawerElement instanceof HTMLElement)) return;
  if (initializedDrawers.has(drawerElement)) return;
  initializedDrawers.add(drawerElement);

  const drawer = drawerElement;
  const backdropClose = drawer.dataset.backdropClose === 'true';

  let animations: ReturnType<typeof animate>[] = [];
  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const handleMotionPreferenceChange = (event: MediaQueryListEvent) => {
    if (event.matches) animations.forEach((animation) => animation.complete());
    if (swipeGesture) {
      swipeGesture.reset();
      getBackdrop()?.style.removeProperty('opacity');
      destroySwipeGesture();
      if (!isAnimating) initSwipeGesture();
    }
  };
  motionQuery.addEventListener('change', handleMotionPreferenceChange);

  const getBackdrop = () => drawer.querySelector('[data-drawer-backdrop]') as HTMLElement | null;
  const getContent = () => drawer.querySelector('[data-drawer-content]') as HTMLElement | null;
  const getCloseButton = () => drawer.querySelector('[data-close-drawer]') as HTMLElement | null;
  const getFocusableElements = (): HTMLElement[] => {
    const selector =
      'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';
    return Array.from(drawer.querySelectorAll(selector)).filter(
      (element): element is HTMLElement =>
        element instanceof HTMLElement &&
        !element.matches(':disabled') &&
        !element.closest('[aria-hidden="true"], [inert]') &&
        element.getClientRects().length > 0
    );
  };

  const focusFirstElement = (): void => {
    const focusable = getFocusableElements();
    if (focusable.length > 0) {
      focusable[0].focus({ preventScroll: true });
      return;
    }
    drawer.focus({ preventScroll: true });
  };

  let isAnimating = false;
  let pendingAction: 'open' | 'close' | null = null;
  // Back closes the drawer; set while it is open
  let releaseHistoryEntry: (() => void) | null = null;
  let lastFocusedElement: HTMLElement | null = null;
  let previousBodyOverflow: string | null = null;

  const LG_BREAKPOINT = 1024;
  let swipeGesture: SwipeGesture | null = null;

  function initSwipeGesture(): void {
    if (window.innerWidth >= LG_BREAKPOINT) return;
    if (swipeGesture) return; // already initialized

    const contentEl = drawer.querySelector<HTMLElement>('[data-drawer-content]');
    const backdropEl = drawer.querySelector<HTMLElement>('[data-drawer-backdrop]');
    if (!contentEl) return;

    swipeGesture = new SwipeGesture({
      direction: 'right',
      element: contentEl,
      target: contentEl,
      distanceThreshold: 0.25,
      onMove: (progress) => {
        if (backdropEl && !motionQuery.matches) {
          backdropEl.style.opacity = String(1 - progress);
        }
      },
      onThreshold: () => void closeDrawer(),
      onCancel: () => {
        if (backdropEl) {
          backdropEl.style.opacity = '';
        }
      },
    });
  }

  function destroySwipeGesture(): void {
    swipeGesture?.destroy();
    swipeGesture = null;
  }

  const mediaQuery = window.matchMedia(`(min-width: ${LG_BREAKPOINT}px)`);
  const handleBreakpointChange = (e: MediaQueryListEvent): void => {
    if (e.matches && swipeGesture) {
      swipeGesture.reset();
      getBackdrop()?.style.removeProperty('opacity');
      destroySwipeGesture();
    } else if (!e.matches && !isAnimating && drawer.classList.contains('drawer-open')) {
      initSwipeGesture();
    }
  };
  mediaQuery.addEventListener('change', handleBreakpointChange);

  const openDrawer = async (): Promise<void> => {
    if (isAnimating) {
      pendingAction = 'open';
      return;
    }
    if (drawer.classList.contains('drawer-open')) return;
    isAnimating = true;
    releaseHistoryEntry = claimOverlayEntry(() => {
      releaseHistoryEntry = null;
      void closeDrawer();
    });
    lastFocusedElement =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    try {
      drawer.classList.remove('hidden');
      drawer.classList.add('drawer-open');
      if (previousBodyOverflow === null) {
        previousBodyOverflow = document.body.style.overflow;
      }
      document.body.style.overflow = 'hidden';

      const backdrop = getBackdrop();
      const content = getContent();

      if (!motionQuery.matches) {
        if (backdrop) {
          animations.push(animate(backdrop, { opacity: [0, 1] }, DRAWER_ANIMATION_CONFIG.enter));
        }
        if (content) {
          animations.push(
            animate(
              content,
              { transform: ['translateX(100%)', 'none'] },
              DRAWER_ANIMATION_CONFIG.enter
            )
          );
        }
      }

      focusFirstElement();
      await Promise.all(animations.map((animation) => animation.finished));
      if (!drawer.isConnected) return;
      backdrop?.style.removeProperty('opacity');
      content?.style.removeProperty('transform');
      drawer.dispatchEvent(new CustomEvent('drawer-opened'));
      initSwipeGesture();
    } finally {
      animations = [];
      isAnimating = false;
      if (drawer.isConnected && pendingAction === 'close') {
        pendingAction = null;
        void closeDrawer();
      } else {
        pendingAction = null;
      }
    }
  };

  const closeDrawer = async (): Promise<void> => {
    if (isAnimating) {
      pendingAction = 'close';
      return;
    }
    if (!drawer.classList.contains('drawer-open')) return;
    isAnimating = true;
    releaseHistoryEntry?.();
    releaseHistoryEntry = null;

    const backdrop = getBackdrop();
    const content = getContent();

    try {
      if (!motionQuery.matches) {
        if (backdrop) {
          const { opacity } = getComputedStyle(backdrop);
          animations.push(
            animate(backdrop, { opacity: [opacity, 0] }, DRAWER_ANIMATION_CONFIG.exit)
          );
        }
        if (content) {
          const { transform } = getComputedStyle(content);
          animations.push(
            animate(
              content,
              { transform: [transform, 'translateX(100%)'] },
              DRAWER_ANIMATION_CONFIG.exit
            )
          );
        }
        destroySwipeGesture();
        await Promise.all(animations.map((animation) => animation.finished));
      }
    } finally {
      animations = [];
      backdrop?.style.removeProperty('opacity');
      content?.style.removeProperty('transform');
      content?.style.removeProperty('transition');
      drawer.classList.remove('drawer-open');
      drawer.classList.add('hidden');
      restoreBodyOverflow();
      isAnimating = false;
      destroySwipeGesture();
    }

    if (!drawer.isConnected) return;
    drawer.dispatchEvent(new CustomEvent('drawer-closed'));

    if (lastFocusedElement && document.contains(lastFocusedElement)) {
      lastFocusedElement.focus({ preventScroll: true });
    }
    lastFocusedElement = null;

    if (pendingAction === 'open') {
      pendingAction = null;
      void openDrawer();
    } else {
      pendingAction = null;
    }
  };

  drawer.addEventListener('drawer:open', openDrawer);
  drawer.addEventListener('drawer:close', closeDrawer);

  const backdrop = getBackdrop();
  if (backdropClose && backdrop) {
    backdrop.addEventListener('click', closeDrawer);
  }

  const closeButton = getCloseButton();
  if (closeButton) {
    closeButton.addEventListener('click', closeDrawer);
  }

  const handleKeydown = (event: KeyboardEvent): void => {
    if (!drawer.classList.contains('drawer-open')) return;

    if (event.key === 'Escape') {
      event.preventDefault();
      closeDrawer();
      return;
    }

    if (event.key !== 'Tab') return;

    const focusable = getFocusableElements();
    if (focusable.length === 0) {
      event.preventDefault();
      drawer.focus({ preventScroll: true });
      return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];

    if (
      event.shiftKey &&
      (document.activeElement === first || !drawer.contains(document.activeElement))
    ) {
      event.preventDefault();
      last.focus();
      return;
    }

    if (
      !event.shiftKey &&
      (document.activeElement === last || !drawer.contains(document.activeElement))
    ) {
      event.preventDefault();
      first.focus();
    }
  };

  document.addEventListener('keydown', handleKeydown);

  function restoreBodyOverflow(): void {
    if (previousBodyOverflow === null) return;
    document.body.style.overflow = previousBodyOverflow;
    previousBodyOverflow = null;
  }

  const cleanup = (): void => {
    releaseHistoryEntry?.();
    animations.forEach((animation) => animation.complete());
    restoreBodyOverflow();
    destroySwipeGesture();
    mediaQuery.removeEventListener('change', handleBreakpointChange);
    motionQuery.removeEventListener('change', handleMotionPreferenceChange);
    document.removeEventListener('keydown', handleKeydown);
  };

  const removalObserver = new MutationObserver(() => {
    if (!document.contains(drawer)) {
      cleanup();
      removalObserver.disconnect();
    }
  });
  removalObserver.observe(document.body, { childList: true, subtree: true });
}

function initAllDrawers(): void {
  initOverlayHistory();
  document.querySelectorAll('[data-drawer]').forEach(initDrawer);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initAllDrawers);
} else {
  initAllDrawers();
}

document.addEventListener('astro:page-load', initAllDrawers);
