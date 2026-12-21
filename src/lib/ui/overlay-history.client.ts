/**
 * Back closes an open drawer or row sheet instead of leaving the page: opening one pushes a
 * same-URL history entry, and closing it any other way steps back off that entry.
 */

import type { TransitionBeforePreparationEvent } from 'astro:transitions/client';

type PageHistoryHandler = (event: PopStateEvent, closeOverlay?: () => void) => void;
const pageHistoryHandlers = new Set<PageHistoryHandler>();

/** Lets a page restore its own history after overlays and before Astro's router. */
export function onPageHistoryPop(handler: PageHistoryHandler): () => void {
  initOverlayHistory();
  pageHistoryHandlers.add(handler);
  return () => pageHistoryHandlers.delete(handler);
}

const ENTRY_KEY = 'overlayEntry';

interface Overlay {
  close: () => void;
}

const state = {
  openOverlay: null as Overlay | null,
  onOverlayEntry: false,
  // A popstate to any other URL is a real navigation, never an overlay step
  pageHref: '',
  releaseTimer: null as ReturnType<typeof setTimeout> | null,
  // Resolvers for our own history.back() calls, whose popstate nobody else may see
  selfPops: [] as Array<() => void>,
  // Bound once per tab: the listeners outlive soft navigations on purpose
  boundWindow: null as Window | null,
};

const settleWaiters: Array<() => void> = [];

function isSettled(): boolean {
  return state.releaseTimer === null && state.selfPops.length === 0;
}

function notifySettled(): void {
  if (isSettled()) settleWaiters.splice(0).forEach((resolve) => resolve());
}

/**
 * Resolves once a closing overlay has stepped back off its entry. A page that writes its URL
 * with replaceState as an overlay closes waits for this, or the step back restores the old URL.
 */
export function afterOverlayHistory(): Promise<void> {
  if (isSettled()) return Promise.resolve();
  return new Promise((resolve) => settleWaiters.push(resolve));
}

/** A release timer may fire after a test swapped `window` out. */
function hostWindow(): Window {
  return state.boundWindow ?? window;
}

function isOverlayEntry(entryState: unknown): boolean {
  return typeof entryState === 'object' && entryState !== null && ENTRY_KEY in entryState;
}

function pushEntry(): void {
  const { history, location } = hostWindow();
  // Astro's own fields (index, scroll) ride along, so its router reads the entry as this page
  history.pushState({ ...(history.state ?? {}), [ENTRY_KEY]: true }, '');
  state.onOverlayEntry = true;
  state.pageHref = location.href;
}

function cancelRelease(): void {
  if (state.releaseTimer !== null) clearTimeout(state.releaseTimer);
  state.releaseTimer = null;
  notifySettled();
}

/** Steps back off the overlay entry; resolves once that popstate has been swallowed. */
function popEntry(): Promise<void> {
  state.onOverlayEntry = false;
  return new Promise((resolve) => {
    const done = () => {
      const index = state.selfPops.indexOf(done);
      if (index !== -1) state.selfPops.splice(index, 1);
      resolve();
      notifySettled();
    };
    state.selfPops.push(done);
    hostWindow().history.back();
    // A traversal the browser drops must not hold up a navigation waiting on it
    setTimeout(done, 1000);
  });
}

function onPopState(event: PopStateEvent): void {
  const arrivedOnEntry = isOverlayEntry(event.state);
  const selfPop = state.selfPops[0];
  if (selfPop) {
    event.stopImmediatePropagation();
    state.onOverlayEntry = arrivedOnEntry;
    selfPop();
    // An overlay opened while we stepped back; it gets its entry now
    if (state.openOverlay && !state.onOverlayEntry) pushEntry();
    return;
  }
  const wasOnEntry = state.onOverlayEntry;
  state.onOverlayEntry = arrivedOnEntry;
  if (hostWindow().location.href !== state.pageHref || (!wasOnEntry && !arrivedOnEntry)) {
    const closeOverlay = wasOnEntry ? state.openOverlay?.close : undefined;
    if (wasOnEntry) state.openOverlay = null;
    for (const handler of pageHistoryHandlers) handler(event, closeOverlay);
    return;
  }
  // Astro and the page would treat this step as a navigation and re-render
  event.stopImmediatePropagation();
  if (wasOnEntry) {
    const closing = state.openOverlay;
    state.openOverlay = null;
    closing?.close();
  } else {
    void popEntry();
  }
  for (const handler of pageHistoryHandlers) handler(event);
}

/** A link followed with an overlay open: step off its entry first, so the next page replaces it. */
function onBeforePreparation(event: Event): void {
  const preparation = event as TransitionBeforePreparationEvent;
  // A traverse is handled in onPopState
  if (preparation.navigationType === 'traverse') return;
  if (!state.openOverlay && !state.onOverlayEntry) return;
  const load = preparation.loader;
  preparation.loader = async () => {
    // Only once loading starts: a navigation prevented before then keeps its overlay and entry.
    // Cleared before the pop, or the swallowed popstate would push the entry back.
    state.openOverlay = null;
    cancelRelease();
    // A replace overwrites the entry itself
    if (preparation.navigationType === 'push' && state.onOverlayEntry) await popEntry();
    await load();
  };
}

function onPageLoad(): void {
  state.onOverlayEntry = isOverlayEntry(hostWindow().history.state);
  // A reload, or Back from another page, can land on an entry whose overlay is gone. Stepping
  // off it now spares the user a Back that would only re-render this page.
  if (state.onOverlayEntry && !state.openOverlay && state.selfPops.length === 0) {
    state.pageHref = hostWindow().location.href;
    void popEntry();
  }
}

/** Binds the history listeners once per tab, ahead of Astro's router. */
export function initOverlayHistory(): void {
  if (state.boundWindow === window) return;
  state.boundWindow = window;
  pageHistoryHandlers.clear();
  state.openOverlay = null;
  state.selfPops.length = 0;
  cancelRelease();
  onPageLoad();
  // Window listeners fire in the order they were added, and stopImmediatePropagation only hides
  // the step from those added later: BaseLayout binds this before ClientRouter loads its router
  window.addEventListener('popstate', onPopState, true);
  document.addEventListener('astro:before-preparation', onBeforePreparation);
  document.addEventListener('astro:page-load', onPageLoad);
}

/**
 * Gives an opening overlay a history entry; `close` runs when Back pops it. Call the returned
 * function when the overlay closes any other way.
 */
export function claimOverlayEntry(close: () => void): () => void {
  initOverlayHistory();
  const overlay: Overlay = { close };
  state.openOverlay = overlay;
  cancelRelease();
  // An overlay that opens as another closes keeps its entry: history never grows
  if (!state.onOverlayEntry && state.selfPops.length === 0) pushEntry();
  return () => {
    if (state.openOverlay !== overlay) return;
    state.openOverlay = null;
    // Wait a tick: the row sheet hands off to the edit drawer within one click
    state.releaseTimer = setTimeout(() => {
      state.releaseTimer = null;
      if (!state.openOverlay && state.onOverlayEntry) void popEntry();
      else notifySettled();
    }, 0);
  };
}
