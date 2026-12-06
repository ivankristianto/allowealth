import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import {
  initNavPending,
  NAV_PENDING_ATTR,
  NAV_PRESSED_ATTR,
  startNavPending,
  stopNavPending,
} from './nav-pending.client';

describe('nav pending cue', () => {
  let originalWindow: typeof globalThis.window | undefined;
  let originalDocument: typeof globalThis.document | undefined;
  let testWindow: Window;

  beforeEach(() => {
    originalWindow = globalThis.window;
    originalDocument = globalThis.document;
    testWindow = new Window({ url: 'http://localhost/dashboard' });
    (globalThis as Record<string, unknown>).window = testWindow;
    (globalThis as Record<string, unknown>).document = testWindow.document;
    testWindow.document.body.innerHTML = `
      <nav data-sidebar><a href="/budget" data-nav-href="/budget" id="sidebar-budget">Budget</a></nav>
      <main id="main-content"><a href="/accounts" id="content-link"><span id="content-link-label">Accounts</span></a></main>
      <nav data-bottom-nav>
        <a href="/transactions" data-nav-item id="tab-activity">Activity</a>
        <button type="button" data-more-open data-nav-item id="more-tab">More</button>
      </nav>
      <dialog data-more-sheet><a href="/forecast" id="sheet-forecast">Forecast</a></dialog>
    `;
    initNavPending();
  });

  afterEach(() => {
    stopNavPending();
    (globalThis as Record<string, unknown>).window = originalWindow;
    (globalThis as Record<string, unknown>).document = originalDocument;
    testWindow.close();
  });

  const byId = (id: string) => testWindow.document.getElementById(id) as unknown as Element;
  const root = () => testWindow.document.documentElement;
  const main = () => byId('main-content');
  const flushMicrotasks = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

  const prepare = (
    source?: Element,
    loader: (event: Event) => Promise<void> = async () => {},
    preventInListener = false
  ) => {
    const controller = new AbortController();
    const event = new testWindow.Event('astro:before-preparation', { cancelable: true });
    Object.assign(event, {
      sourceElement: source,
      signal: controller.signal,
      loader: () => loader(event as unknown as Event),
    });
    if (preventInListener) {
      testWindow.document.addEventListener('astro:before-preparation', (e) => e.preventDefault(), {
        once: true,
      });
    }
    testWindow.document.dispatchEvent(event);
    return {
      controller,
      run: () => (event as unknown as { loader: () => Promise<void> }).loader(),
    };
  };

  const fire = (type: string) => testWindow.document.dispatchEvent(new testWindow.Event(type));

  it('marks the page busy and the tapped link pressed', () => {
    prepare(byId('content-link-label'));

    expect(root().hasAttribute(NAV_PENDING_ATTR)).toBe(true);
    expect(main().getAttribute('aria-busy')).toBe('true');
    expect(byId('content-link').hasAttribute(NAV_PRESSED_ATTR)).toBe(true);
  });

  it('clears everything after the swap, including the persisted sidebar link', () => {
    prepare(byId('sidebar-budget'));
    fire('astro:after-swap');

    expect(root().hasAttribute(NAV_PENDING_ATTR)).toBe(false);
    expect(main().hasAttribute('aria-busy')).toBe(false);
    expect(byId('sidebar-budget').hasAttribute(NAV_PRESSED_ATTR)).toBe(false);
  });

  it('presses the More tab for a link inside the closing More sheet', () => {
    prepare(byId('sheet-forecast'));

    expect(byId('more-tab').hasAttribute(NAV_PRESSED_ATTR)).toBe(true);
    expect(byId('sheet-forecast').hasAttribute(NAV_PRESSED_ATTR)).toBe(false);
  });

  it('shows only the bar for back/forward, which has no source element', () => {
    prepare(undefined);

    expect(root().hasAttribute(NAV_PENDING_ATTR)).toBe(true);
    expect(testWindow.document.querySelector(`[${NAV_PRESSED_ATTR}]`)).toBeNull();
  });

  it('hands over to a navigation that supersedes the pending one', async () => {
    const first = prepare(byId('tab-activity'));
    first.controller.abort();
    // Removing the attribute here would restart the bar's show delay
    expect(root().hasAttribute(NAV_PENDING_ATTR)).toBe(true);
    prepare(byId('content-link'));
    await flushMicrotasks();

    expect(root().hasAttribute(NAV_PENDING_ATTR)).toBe(true);
    expect(byId('tab-activity').hasAttribute(NAV_PRESSED_ATTR)).toBe(false);
    expect(byId('content-link').hasAttribute(NAV_PRESSED_ATTR)).toBe(true);
  });

  it('clears when a navigation is aborted with nothing after it', async () => {
    prepare(byId('tab-activity')).controller.abort();
    await flushMicrotasks();

    expect(root().hasAttribute(NAV_PENDING_ATTR)).toBe(false);
    expect(byId('tab-activity').hasAttribute(NAV_PRESSED_ATTR)).toBe(false);
  });

  it('clears when the page loader throws', async () => {
    const { run } = prepare(byId('tab-activity'), async () => {
      throw new Error('network down');
    });

    await expect(run()).rejects.toThrow('network down');
    expect(root().hasAttribute(NAV_PENDING_ATTR)).toBe(false);
    expect(main().hasAttribute('aria-busy')).toBe(false);
  });

  it('keeps the cue while a successful loader hands over to the swap', async () => {
    const { run } = prepare(byId('tab-activity'));
    await run();

    expect(root().hasAttribute(NAV_PENDING_ATTR)).toBe(true);
  });

  it('clears when the loader hands the URL to the browser, as for a CSV download', async () => {
    const { run } = prepare(byId('content-link'), async (event) => event.preventDefault());
    await run();

    expect(root().hasAttribute(NAV_PENDING_ATTR)).toBe(false);
    expect(main().hasAttribute('aria-busy')).toBe(false);
    expect(byId('content-link').hasAttribute(NAV_PRESSED_ATTR)).toBe(false);
  });

  it('clears when another listener cancels the navigation', async () => {
    prepare(byId('content-link'), undefined, true);
    await flushMicrotasks();

    expect(root().hasAttribute(NAV_PENDING_ATTR)).toBe(false);
  });

  it('clears a page restored from the back/forward cache', () => {
    prepare(byId('tab-activity'));
    const pageshow = new testWindow.Event('pageshow');
    Object.assign(pageshow, { persisted: true });
    testWindow.dispatchEvent(pageshow);

    expect(root().hasAttribute(NAV_PENDING_ATTR)).toBe(false);
  });

  it('ignores a stale token from an earlier navigation', () => {
    const stale = startNavPending(byId('tab-activity'));
    startNavPending(byId('content-link'));
    stopNavPending(stale);

    expect(root().hasAttribute(NAV_PENDING_ATTR)).toBe(true);
    expect(byId('content-link').hasAttribute(NAV_PRESSED_ATTR)).toBe(true);
  });
});
