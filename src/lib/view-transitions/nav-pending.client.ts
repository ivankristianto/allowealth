import type { TransitionBeforePreparationEvent } from 'astro:transitions/client';

/** On <html>: components.css shows the progress bar after a short delay. Swapping in the new page clears it. */
export const NAV_PENDING_ATTR = 'data-nav-pending';
/** On the tapped link or button, so the tap reads as registered before the bar shows. */
export const NAV_PRESSED_ATTR = 'data-nav-pressed';

interface PendingNavigation {
  token: number;
  pressed: Element | null;
  main: Element | null;
}

// Module state is safe here: a pending navigation spans the swap, and the module outlives it.
let current: PendingNavigation | null = null;
let lastToken = 0;

function pressedTarget(source: Element | undefined): Element | null {
  const control = source?.closest('a[href], button');
  if (!control) return null;
  // The More sheet closes as soon as one of its links is tapped, so the More tab carries the cue.
  if (control.closest('[data-more-sheet]')) return document.querySelector('[data-more-open]');
  return control;
}

/** Returns the token that `stopNavPending` needs to end this navigation and no later one. */
export function startNavPending(source?: Element): number {
  stopNavPending();
  const pressed = pressedTarget(source);
  const main = document.querySelector('main');
  pressed?.setAttribute(NAV_PRESSED_ATTR, '');
  main?.setAttribute('aria-busy', 'true');
  document.documentElement.setAttribute(NAV_PENDING_ATTR, '');
  lastToken += 1;
  current = { token: lastToken, pressed, main };
  return lastToken;
}

/** Without a token, ends whatever navigation is pending. */
export function stopNavPending(token?: number): void {
  if (!current || (token !== undefined && token !== current.token)) return;
  // The desktop sidebar is transition:persist, so its pressed link survives the swap.
  current.pressed?.removeAttribute(NAV_PRESSED_ATTR);
  current.main?.removeAttribute('aria-busy');
  document.documentElement.removeAttribute(NAV_PENDING_ATTR);
  current = null;
}

function onBeforePreparation(event: TransitionBeforePreparationEvent): void {
  const token = startNavPending(event.sourceElement);

  // The router aborts a superseded navigation just before the next one dispatches this event.
  // Waiting a microtask lets that next start take over instead of blinking the cue off and on.
  event.signal.addEventListener('abort', () => queueMicrotask(() => stopNavPending(token)), {
    once: true,
  });

  // A prevented event hands the URL to the browser (location.href). For a download, such as the
  // CSV template link, the page never unloads, so the cue must end here; a real page load shows
  // the browser's own progress indicator instead.
  const endIfHandedToBrowser = () => {
    if (event.defaultPrevented) stopNavPending(token);
  };
  queueMicrotask(endIfHandedToBrowser);

  const load = event.loader;
  event.loader = async () => {
    try {
      await load();
    } catch (error) {
      stopNavPending(token);
      throw error;
    }
    endIfHandedToBrowser();
  };
}

export function initNavPending(): void {
  document.addEventListener('astro:before-preparation', onBeforePreparation);
  document.addEventListener('astro:after-swap', () => stopNavPending());
  // A page restored from the back/forward cache comes back exactly as it left, cue included.
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) stopNavPending();
  });
}
