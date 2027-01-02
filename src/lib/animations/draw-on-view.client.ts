import { onPageReady } from '@/lib/page-lifecycle.client';

export interface Drawing {
  key: string;
  play(): void;
  settle(): void;
}

type Watched = Drawing & { hideIfUnseen?: () => void; isDrawn?: boolean };

type VisibleArea = Pick<
  IntersectionObserverEntry,
  'intersectionRatio' | 'intersectionRect' | 'rootBounds'
>;

const VISIT_STORAGE_KEY = 'chart-draw-visit';
const MOSTLY_VISIBLE = 0.6;
const THRESHOLDS = Array.from({ length: 11 }, (_, step) => step / 10);

const watched = new Map<Element, Watched>();
let visit = { path: '', drawn: new Set<string>() };
let observer: IntersectionObserver | null = null;
let isListening = false;
let hasStarted = false;

const motionQuery = () => window.matchMedia('(prefers-reduced-motion: reduce)');
export const prefersReducedMotion = (): boolean => motionQuery().matches;

function loadVisit(): typeof visit {
  try {
    const saved = JSON.parse(sessionStorage.getItem(VISIT_STORAGE_KEY) ?? '{}');
    return { path: String(saved.path ?? ''), drawn: new Set<string>(saved.drawn ?? []) };
  } catch {
    return { path: '', drawn: new Set() };
  }
}

function saveVisit(): void {
  try {
    if (visit.drawn.size === 0) {
      sessionStorage.removeItem(VISIT_STORAGE_KEY);
      return;
    }
    sessionStorage.setItem(
      VISIT_STORAGE_KEY,
      JSON.stringify({ path: visit.path, drawn: [...visit.drawn] })
    );
  } catch {
    return;
  }
}

function markDrawn(element: Element, drawing: Watched): void {
  observer?.unobserve(element);
  drawing.isDrawn = true;
  visit.drawn.add(drawing.key);
  saveVisit();
}

function isMostlyVisible({
  intersectionRatio,
  intersectionRect,
  rootBounds,
}: VisibleArea): boolean {
  const fillsScreen =
    rootBounds !== null && intersectionRect.height >= rootBounds.height * MOSTLY_VISIBLE;
  return intersectionRatio >= MOSTLY_VISIBLE || fillsScreen;
}

function handleEntries(entries: IntersectionObserverEntry[]): void {
  for (const entry of entries) {
    const drawing = watched.get(entry.target);
    if (!drawing || drawing.isDrawn) continue;
    if (drawing.hideIfUnseen) {
      if (entry.isIntersecting) markDrawn(entry.target, drawing);
      else drawing.hideIfUnseen();
      drawing.hideIfUnseen = undefined;
    } else if (isMostlyVisible(entry)) {
      markDrawn(entry.target, drawing);
      drawing.play();
    }
  }
}

function watch(element: Element, drawing: Watched): void {
  if (!observer || prefersReducedMotion() || visit.drawn.has(drawing.key)) {
    drawing.settle();
    return;
  }
  watched.set(element, drawing);
  observer.observe(element);
}

export function drawWhenSeen(element: Element, drawing: Drawing): void {
  startDrawOnView();
  watch(element, { ...drawing });
}

export function stopWatching(element: Element): void {
  observer?.unobserve(element);
  watched.delete(element);
}

const setState = (group: Element, state: 'wait' | 'play' | null) => {
  if (state) group.setAttribute('data-draw-state', state);
  else group.removeAttribute('data-draw-state');
};

export function watchBars(root: ParentNode, { drawVisible = false } = {}): void {
  for (const element of watched.keys()) {
    if (!element.isConnected) stopWatching(element);
  }
  for (const group of root.querySelectorAll<HTMLElement>('[data-draw]')) {
    setState(group, drawVisible ? 'wait' : null);
    watch(group, {
      key: group.dataset.draw ?? '',
      play: () => setState(group, 'play'),
      settle: () => setState(group, null),
      hideIfUnseen: drawVisible ? undefined : () => setState(group, 'wait'),
    });
  }
}

function settleAll(): void {
  observer?.disconnect();
  observer = null;
  for (const drawing of watched.values()) drawing.settle();
}

function settleFocused(event: Event): void {
  const group = (event.target as Element).closest('[data-draw]');
  const drawing = group && watched.get(group);
  if (!drawing || drawing.isDrawn) return;
  markDrawn(group, drawing);
  drawing.settle();
}

function clearFinished(event: AnimationEvent): void {
  if (event.animationName !== 'chart-draw') return;
  const group = (event.target as Element).closest('[data-draw]');
  if (group && [...group.querySelectorAll('[data-draw-fill]')].at(-1) === event.target) {
    setState(group, null);
  }
}

function observeViewport(): IntersectionObserver | null {
  if (!('IntersectionObserver' in window)) return null;
  const scroller = document.querySelector('[data-scroll-container]');
  const bottomMenu = scroller ? parseFloat(getComputedStyle(scroller).paddingBottom) || 0 : 0;
  return new IntersectionObserver(handleEntries, {
    rootMargin: `0px 0px -${bottomMenu}px`,
    threshold: THRESHOLDS,
  });
}

function startVisit(signal: AbortSignal): void {
  const arrivedByLink = hasStarted;
  if (!hasStarted) visit = loadVisit();
  hasStarted = true;

  const isNewVisit = visit.path !== window.location.pathname;
  if (isNewVisit) visit = { path: window.location.pathname, drawn: new Set() };
  saveVisit();

  observer?.disconnect();
  watched.clear();
  observer = observeViewport();
  watchBars(document, { drawVisible: arrivedByLink && isNewVisit });

  document.addEventListener('focusin', settleFocused, { signal });
  document.addEventListener('animationend', clearFinished, { signal });
  window.addEventListener('beforeprint', settleAll, { signal });
  motionQuery().addEventListener('change', ({ matches }) => matches && settleAll(), { signal });
}

export function startDrawOnView(): void {
  if (isListening) return;
  isListening = true;
  onPageReady(startVisit, { afterSwap: true });
}
