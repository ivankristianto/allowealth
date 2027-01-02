import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { onPageReady } from './page-lifecycle.client';

describe('onPageReady', () => {
  let originalWindow: typeof globalThis.window | undefined;
  let originalDocument: typeof globalThis.document | undefined;
  let originalAbortController: typeof globalThis.AbortController | undefined;
  let testWindow: Window;

  beforeEach(() => {
    originalWindow = globalThis.window;
    originalDocument = globalThis.document;
    originalAbortController = globalThis.AbortController;

    testWindow = new Window({ url: 'http://localhost/login' });
    (globalThis as Record<string, unknown>).window = testWindow;
    (globalThis as Record<string, unknown>).document = testWindow.document;
    (globalThis as Record<string, unknown>).AbortController = testWindow.AbortController;
  });

  afterEach(() => {
    (globalThis as Record<string, unknown>).window = originalWindow;
    (globalThis as Record<string, unknown>).document = originalDocument;
    (globalThis as Record<string, unknown>).AbortController = originalAbortController;
    testWindow.close();
  });

  const swapBody = () => {
    const newBody = testWindow.document.createElement('body');
    testWindow.document.body.replaceWith(newBody);
  };

  const dispatch = (event: string) => {
    testWindow.document.dispatchEvent(new testWindow.Event(event));
  };

  const softNavigate = () => {
    swapBody();
    dispatch('astro:page-load');
  };

  it('runs setup immediately when the document has already been parsed', () => {
    let runs = 0;
    onPageReady(() => runs++);
    expect(runs).toBe(1);
  });

  it('does not run setup twice when the initial astro:page-load fires', () => {
    let runs = 0;
    onPageReady(() => runs++);
    testWindow.document.dispatchEvent(new testWindow.Event('astro:page-load'));
    expect(runs).toBe(1);
  });

  it('runs a setup once per page when two pages start the same one', () => {
    let runs = 0;
    const setup = () => void runs++;
    onPageReady(setup);
    softNavigate();
    onPageReady(setup);
    expect(runs).toBe(2);
    softNavigate();
    expect(runs).toBe(3);
  });

  it('starts a setup again when its first run failed', () => {
    let runs = 0;
    const setup = () => {
      runs++;
      if (runs === 1) throw new Error('first run failed');
    };
    expect(() => onPageReady(setup)).toThrow('first run failed');
    onPageReady(setup);
    softNavigate();
    expect(runs).toBe(3);
  });

  it('re-runs setup after a soft navigation swaps the body', () => {
    let runs = 0;
    onPageReady(() => runs++);
    softNavigate();
    softNavigate();
    expect(runs).toBe(3);
  });

  it('aborts the previous run signal before re-running setup', () => {
    const signals: AbortSignal[] = [];
    onPageReady((signal) => signals.push(signal));
    softNavigate();
    expect(signals).toHaveLength(2);
    expect(signals[0]?.aborted).toBe(true);
    expect(signals[1]?.aborted).toBe(false);
  });

  it('runs once per body with the early swap option and keeps the page-load fallback', () => {
    const signals: AbortSignal[] = [];
    onPageReady((signal) => signals.push(signal), { afterSwap: true });
    dispatch('astro:page-load');
    expect(signals).toHaveLength(1);

    for (let count = 0; count < 2; count++) {
      swapBody();
      dispatch('astro:after-swap');
      expect(signals).toHaveLength(count + 2);
      expect(signals[count]?.aborted).toBe(true);
      dispatch('astro:page-load');
      expect(signals).toHaveLength(count + 2);
    }

    softNavigate();
    expect(signals).toHaveLength(4);
    expect(signals[2]?.aborted).toBe(true);
    expect(signals[3]?.aborted).toBe(false);
  });

  it('cleans up the early setup on shield without rebinding until the body changes', () => {
    const signals: AbortSignal[] = [];
    onPageReady((signal) => signals.push(signal), { afterSwap: true });
    swapBody();
    dispatch('astro:after-swap');
    dispatch('app-lock:shield');
    dispatch('astro:page-load');

    expect(signals).toHaveLength(2);
    expect(signals[1]?.aborted).toBe(true);

    softNavigate();
    expect(signals).toHaveLength(3);
    expect(signals[2]?.aborted).toBe(false);
  });
});
