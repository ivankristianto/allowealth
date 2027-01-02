import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';

type Globals = Record<string, unknown>;
const GLOBAL_KEYS = [
  'window',
  'document',
  'sessionStorage',
  'getComputedStyle',
  'IntersectionObserver',
];
const globals = globalThis as Globals;

class FakeObserver {
  static current: FakeObserver | null = null;
  targets = new Set<Element>();
  constructor(private report: (entries: unknown[]) => void) {
    FakeObserver.current = this;
  }
  observe(target: Element) {
    this.targets.add(target);
  }
  unobserve(target: Element) {
    this.targets.delete(target);
  }
  disconnect() {
    this.targets.clear();
  }
  show(target: Element, ratio: number, visibleHeight = 0) {
    if (!this.targets.has(target)) return;
    this.report([
      {
        target,
        isIntersecting: ratio > 0,
        intersectionRatio: ratio,
        intersectionRect: { height: visibleHeight },
        rootBounds: { height: 800 },
      },
    ]);
  }
}

describe('draw on view', () => {
  let saved: Globals;
  let win: Window;
  let draw: typeof import('./draw-on-view.client');
  let motion: EventTarget & { matches: boolean };
  let visits = 0;

  const chart = (key = 'budget') => `<div data-draw="${key}"><i data-draw-fill="right"></i></div>`;
  const group = () => document.querySelector('[data-draw]')!;
  const state = () => group().getAttribute('data-draw-state');
  const show = (ratio: number, height?: number) =>
    FakeObserver.current!.show(group(), ratio, height);

  function openPage(url: string, html = chart()): void {
    win.happyDOM.setURL(url);
    const body = win.document.createElement('body');
    body.innerHTML = html;
    win.document.body.replaceWith(body);
    win.document.dispatchEvent(new win.Event('astro:after-swap'));
  }

  function replaceRegion(html = chart()): void {
    document.body.innerHTML = html;
    draw.watchBars(document.body);
  }

  beforeAll(async () => {
    saved = Object.fromEntries(GLOBAL_KEYS.map((key) => [key, globals[key]]));
    win = new Window({ url: 'http://localhost/start' });
    motion = Object.assign(new EventTarget(), { matches: false });
    Object.assign(win, { matchMedia: () => motion });
    globals.window = win;
    globals.document = win.document;
    globals.sessionStorage = win.sessionStorage;
    globals.IntersectionObserver = FakeObserver;
    Object.assign(win, { IntersectionObserver: FakeObserver });
    globals.getComputedStyle = win.getComputedStyle.bind(win);
    draw = await import('./draw-on-view.client');
    draw.startDrawOnView();
  });

  afterAll(() => {
    Object.assign(globals, saved);
    win.close();
  });

  beforeEach(() => {
    motion.matches = false;
    Object.assign(win, { IntersectionObserver: FakeObserver });
    openPage(`http://localhost/page-${++visits}`);
  });

  it('waits until most of the chart is visible, then plays once', () => {
    expect(state()).toBe('wait');
    show(0.3);
    expect(state()).toBe('wait');
    show(0.7);
    expect(state()).toBe('play');

    const end = Object.assign(new win.Event('animationend', { bubbles: true }), {
      animationName: 'chart-draw',
    });
    win.document.querySelector('[data-draw-fill]')!.dispatchEvent(end);
    expect(state()).toBeNull();
    show(0);
    show(1);
    expect(state()).toBeNull();
  });

  it('starts a chart taller than the screen once it fills most of the screen', () => {
    show(0);
    show(0.2, 500);
    expect(state()).toBe('play');
  });

  it('shows a drawn chart as final after a partial update, a filter link and a restored snapshot', () => {
    show(0);
    show(1);
    const snapshot = document.body.innerHTML;
    replaceRegion();
    expect(state()).toBeNull();
    replaceRegion(snapshot);
    expect(state()).toBeNull();
    openPage(`http://localhost/page-${visits}?month=2`);
    expect(state()).toBeNull();
    openPage(`http://localhost/other-${visits}`);
    show(1);
    expect(state()).toBe('play');
  });

  it('stores nothing until a chart has drawn, and clears it on the next page', () => {
    expect(win.sessionStorage.length).toBe(0);
    show(1);
    expect(win.sessionStorage.length).toBe(1);
    openPage(`http://localhost/no-charts-${visits}`, '');
    expect(win.sessionStorage.length).toBe(0);
  });

  it('still draws a chart that a partial update replaced before it was seen', () => {
    show(0);
    replaceRegion();
    show(0);
    expect(state()).toBe('wait');
    show(1);
    expect(state()).toBe('play');
  });

  it('goes to the final state when motion is reduced, on print and on focus', () => {
    motion.matches = true;
    openPage(`http://localhost/reduced-${visits}`);
    expect(state()).toBeNull();

    for (const settle of [
      () => motion.dispatchEvent(Object.assign(new Event('change'), { matches: true })),
      () => win.dispatchEvent(new win.Event('beforeprint')),
      () => group().dispatchEvent(new win.Event('focusin', { bubbles: true }) as unknown as Event),
    ]) {
      motion.matches = false;
      openPage(`http://localhost/settle-${++visits}`);
      show(0);
      expect(state()).toBe('wait');
      settle();
      expect(state()).toBeNull();
    }
  });

  it('shows the final state without IntersectionObserver', () => {
    delete (win as unknown as Globals).IntersectionObserver;
    openPage(`http://localhost/unsupported-${visits}`);
    expect(state()).toBeNull();

    const calls: string[] = [];
    draw.drawWhenSeen(group(), {
      key: 'canvas',
      play: () => calls.push('play'),
      settle: () => calls.push('settle'),
    });
    expect(calls).toEqual(['settle']);
  });
});
