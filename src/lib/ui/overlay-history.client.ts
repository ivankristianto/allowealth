/**
 * Back closes an open drawer or row sheet instead of leaving the page. Opening one pushes a
 * same-URL history entry, so Back (the button, Android's back, the iOS edge swipe) lands on the
 * page's own entry and closes the overlay. Closing it any other way steps back off that entry.
 */

import type { TransitionBeforePreparationEvent } from 'astro:transitions/client';

const ENTRY_KEY = 'overlayEntry';

interface Overlay {
  close: () => void;
}

// The open overlay that owns the entry
let owner: Overlay | null = null;
// Whether the current history entry is an overlay entry
let onEntry = false;
// The URL the overlay entry was pushed over; a popstate to any other URL is a real navigation
let baseHref = '';
let releaseTimer: ReturnType<typeof setTimeout> | null = null;
// Our own tab().history.back() calls: their popstate is swallowed before Astro or the page sees it
const selfPops: Array<() => void> = [];
// Bound once per window: the listeners outlive soft navigations on purpose
let boundWindow: Window | null = null;

/** The window the listeners are bound to; a timer may fire after a test swapped it out. */
function tab(): Window {
  return boundWindow ?? window;
}

function isOverlayEntry(state: unknown): boolean {
  return typeof state === 'object' && state !== null && ENTRY_KEY in state;
}

function pushEntry(): void {
  // Astro's own fields (index, scroll) ride along, so its router reads the entry as this page
  tab().history.pushState({ ...(tab().history.state ?? {}), [ENTRY_KEY]: true }, '');
  onEntry = true;
  baseHref = tab().location.href;
}

function withoutEntryKey(state: unknown): unknown {
  if (!isOverlayEntry(state)) return state;
  const { [ENTRY_KEY]: _entry, ...rest } = state as Record<string, unknown>;
  return rest;
}

/** Steps back off the overlay entry; resolves once that popstate has been swallowed. */
function popEntry(): Promise<void> {
  onEntry = false;
  return new Promise((resolve) => {
    const done = () => {
      const index = selfPops.indexOf(done);
      if (index !== -1) selfPops.splice(index, 1);
      resolve();
    };
    selfPops.push(done);
    tab().history.back();
    // A traversal the browser drops must not hold up a navigation waiting on it
    setTimeout(done, 1000);
  });
}

function onPopState(event: PopStateEvent): void {
  const arrivedOnEntry = isOverlayEntry(event.state);
  const selfPop = selfPops[0];
  if (selfPop) {
    event.stopImmediatePropagation();
    onEntry = arrivedOnEntry;
    selfPop();
    // An overlay opened while we stepped back; it gets its entry now
    if (owner && !onEntry) pushEntry();
    return;
  }
  const wasOnEntry = onEntry;
  onEntry = arrivedOnEntry;
  if (tab().location.href !== baseHref || (!wasOnEntry && !arrivedOnEntry)) {
    // A real navigation: the page swap takes the overlay with it
    if (wasOnEntry) owner = null;
    return;
  }
  // A step between this page's entry and its overlay entry: neither Astro nor the page may
  // treat it as a navigation, or they would re-render the page
  event.stopImmediatePropagation();
  if (wasOnEntry) {
    const closing = owner;
    owner = null;
    closing?.close();
  } else {
    // Forward onto an entry whose overlay is gone
    void popEntry();
  }
}

/** A link followed with an overlay open: step off its entry first, so the new page replaces it. */
function onBeforePreparation(event: Event): void {
  const preparation = event as TransitionBeforePreparationEvent;
  // A replace overwrites the overlay entry itself; a traverse is handled in onPopState
  if (preparation.navigationType !== 'push' || !onEntry) return;
  owner = null;
  if (releaseTimer !== null) clearTimeout(releaseTimer);
  releaseTimer = null;
  const load = preparation.loader;
  preparation.loader = async () => {
    await popEntry();
    await load();
  };
}

function onPageLoad(): void {
  // Back from another page, or a reload, can land on an entry whose overlay is gone; it is
  // left as a plain entry for this page rather than stepped off, which would be a second Back
  if (isOverlayEntry(tab().history.state) && !owner) {
    tab().history.replaceState(withoutEntryKey(tab().history.state), '');
  }
  onEntry = isOverlayEntry(tab().history.state);
}

/** Binds the history listeners once per tab, ahead of Astro's router. */
export function initOverlayHistory(): void {
  if (boundWindow === window) return;
  boundWindow = window;
  owner = null;
  selfPops.length = 0;
  onPageLoad();
  // Window listeners fire in the order they were added, and stopImmediatePropagation only hides
  // the step from those added later: BaseLayout binds this before ClientRouter loads its router
  window.addEventListener('popstate', onPopState);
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
  owner = overlay;
  if (releaseTimer !== null) clearTimeout(releaseTimer);
  releaseTimer = null;
  // An overlay that opens as another closes keeps its entry: history never grows
  if (!onEntry && selfPops.length === 0) pushEntry();
  return () => {
    if (owner !== overlay) return;
    owner = null;
    // Wait a tick: the row sheet hands off to the edit drawer within one click
    releaseTimer = setTimeout(() => {
      releaseTimer = null;
      if (!owner && onEntry) void popEntry();
    }, 0);
  };
}
