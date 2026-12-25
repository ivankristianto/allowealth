import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';

const GLOBAL_KEYS = [
  'window',
  'document',
  'requestAnimationFrame',
  'CustomEvent',
  'DOMParser',
  'Element',
  'EventTarget',
];
const ROWS = '<div data-history-row>January</div><div data-history-row>February</div>';

interface StartedAnimation {
  target: HTMLElement;
  keyframes: Record<string, unknown>;
  onfinish: (() => void) | null;
}

describe('budget history rows', () => {
  const globals = globalThis as Record<string, unknown>;
  let saved: Record<string, unknown>;
  let win: Window;
  let started: StartedAnimation[];
  let frameCallbacks: (() => void)[];
  let reducedMotion: boolean;
  let region: HTMLElement;
  let renderHistoryTable: typeof import('./BudgetHistoryRenderer.client').renderHistoryTable;

  const nextFrame = () => frameCallbacks.splice(0).forEach((callback) => callback());

  beforeEach(async () => {
    saved = Object.fromEntries(GLOBAL_KEYS.map((key) => [key, globals[key]]));
    win = new Window({ url: 'http://localhost/budget/history' });
    started = [];
    frameCallbacks = [];
    reducedMotion = false;
    Object.assign(win, { matchMedia: () => ({ matches: reducedMotion, addEventListener() {} }) });
    Object.assign(win.HTMLElement.prototype, {
      animate(this: HTMLElement, keyframes: Record<string, unknown>) {
        const animation = { target: this, keyframes, onfinish: null, cancel() {} };
        started.push(animation);
        return animation;
      },
    });
    Object.assign(globals, {
      window: win,
      document: win.document,
      requestAnimationFrame: (callback: () => void) => frameCallbacks.push(callback),
      CustomEvent: win.CustomEvent,
      DOMParser: win.DOMParser,
      Element: win.Element,
      EventTarget: win.Element,
    });
    region = document.createElement('div');
    document.body.append(region);
    ({ renderHistoryTable } = await import('./BudgetHistoryRenderer.client'));
  });

  afterEach(() => {
    Object.assign(globals, saved);
    win.close();
  });

  it('slides each row up once its bars are measured in place, leaving no inline style', async () => {
    renderHistoryTable(region, ROWS);
    const rows = [...region.querySelectorAll<HTMLElement>('[data-history-row]')];
    expect(rows.map((row) => row.style.opacity)).toEqual(['0', '0']);
    nextFrame();
    expect(started.length).toBe(0);
    nextFrame();

    const slides = started.filter(({ keyframes }) => 'transform' in keyframes);
    expect(slides.map(({ target }) => target.textContent)).toEqual(['January', 'February']);
    expect(slides[0]?.keyframes.transform).toEqual(['translateY(10px)', 'none']);

    for (const animation of started) animation.onfinish?.();
    await new Promise((resolve) => setTimeout(resolve));
    expect(rows.map((row) => row.style.cssText)).toEqual(['', '']);
  });

  it('shows rows in place at once when motion is reduced after the page loaded', () => {
    renderHistoryTable(region, ROWS);
    nextFrame();
    nextFrame();
    started = [];
    reducedMotion = true;
    renderHistoryTable(region, ROWS);
    nextFrame();
    nextFrame();

    expect(started.length).toBe(0);
    expect(region.querySelectorAll('[data-history-row]:not([style])')).toHaveLength(2);
  });
});
