import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';

/** A same-document history stack whose traversals fire popstate a tick later, as browsers do. */
function fakeHistory(win: Window, entries: unknown[] = [{ index: 0 }]) {
  let index = entries.length - 1;
  const history = {
    get state() {
      return entries[index];
    },
    get length() {
      return entries.length;
    },
    pushState(state: unknown) {
      entries.splice(index + 1);
      entries.push(state);
      index += 1;
    },
    replaceState(state: unknown) {
      entries[index] = state;
    },
    back() {
      setTimeout(() => {
        index -= 1;
        const event = new win.Event('popstate');
        Object.defineProperty(event, 'state', { value: entries[index] });
        win.dispatchEvent(event);
      }, 0);
    },
  };
  return { history, position: () => index };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

describe('overlay history', () => {
  let win: Window;
  let originals: Record<string, unknown>;
  let fake: ReturnType<typeof fakeHistory>;
  // Pops the listeners bound after this module (Astro's router, the Transactions page) would see
  let pagePops: number;

  /** A fresh tab, as after a full page load, standing on the last of `entries`. */
  const loadTab = async (entries?: unknown[]) => {
    win?.close();
    win = new Window({ url: 'http://localhost/transactions' });
    fake = fakeHistory(win, entries);
    Object.defineProperty(win, 'history', { value: fake.history });
    Object.assign(globalThis, { window: win, document: win.document });
    const { initOverlayHistory } = await import('./overlay-history.client');
    initOverlayHistory();
    pagePops = 0;
    win.addEventListener('popstate', () => (pagePops += 1));
  };

  beforeEach(async () => {
    originals = { window: globalThis.window, document: globalThis.document };
    await loadTab();
  });

  afterEach(() => {
    win.close();
    Object.assign(globalThis, originals);
  });

  const navigation = (navigationType: string, onLoad: () => void = () => {}) =>
    Object.assign(new win.Event('astro:before-preparation'), {
      navigationType,
      loader: async () => onLoad(),
    });

  const back = async () => {
    fake.history.back();
    await tick();
  };

  it('closes the overlay on Back and keeps the step from the page', async () => {
    const { claimOverlayEntry } = await import('./overlay-history.client');
    let closed = 0;
    claimOverlayEntry(() => (closed += 1));
    expect(fake.history.length).toBe(2);
    await back();
    expect(closed).toBe(1);
    expect(fake.position()).toBe(0);
    expect(pagePops).toBe(0);
  });

  it('lets the report consume its own Back after the overlay has closed', async () => {
    const { claimOverlayEntry, onPageHistoryPop } = await import('./overlay-history.client');
    fake.history.replaceState({ reportScope: 'report', period: '2026-01' });
    fake.history.pushState({ reportScope: 'report', period: '2026-02' });
    fake.history.pushState({ reportScope: 'report', period: '2026-03' });
    const periods: string[] = [];
    const unsubscribe = onPageHistoryPop((event) => {
      if (event.state.period === '2026-03') return;
      periods.push(event.state.period);
      event.stopImmediatePropagation();
    });
    claimOverlayEntry(() => {});

    await back();
    expect(periods).toEqual([]);
    await back();
    expect(periods).toEqual(['2026-02']);
    expect(pagePops).toBe(0);

    unsubscribe();
    await back();
    expect(pagePops).toBe(1);
  });

  it('steps back off the entry when the overlay closes another way, so Back then leaves once', async () => {
    const { claimOverlayEntry } = await import('./overlay-history.client');
    let closed = 0;
    const release = claimOverlayEntry(() => (closed += 1));
    release();
    await tick();
    await tick();
    expect(fake.position()).toBe(0);
    expect(pagePops).toBe(0);
    expect(closed).toBe(0);
  });

  it('waits for a closing overlay to step back before the page writes its URL', async () => {
    const { afterOverlayHistory, claimOverlayEntry } = await import('./overlay-history.client');
    const release = claimOverlayEntry(() => {});
    release();
    let position = -1;
    await afterOverlayHistory().then(() => (position = fake.position()));
    expect(position).toBe(0);
    // Nothing pending: it resolves before a timer could run
    const order: string[] = [];
    const timer = new Promise<void>((resolve) =>
      setTimeout(() => {
        order.push('timer');
        resolve();
      }, 0)
    );
    await afterOverlayHistory().then(() => order.push('settled'));
    await timer;
    expect(order).toEqual(['settled', 'timer']);
  });

  it('hands the entry to an overlay that opens as another closes', async () => {
    const { claimOverlayEntry } = await import('./overlay-history.client');
    const releaseSheet = claimOverlayEntry(() => {});
    releaseSheet();
    let drawerClosed = 0;
    claimOverlayEntry(() => (drawerClosed += 1));
    await tick();
    expect(fake.history.length).toBe(2);
    expect(fake.position()).toBe(1);
    await back();
    expect(drawerClosed).toBe(1);
    expect(fake.position()).toBe(0);
  });

  it('opening drawer after drawer never grows history', async () => {
    const { claimOverlayEntry } = await import('./overlay-history.client');
    for (let i = 0; i < 3; i++) {
      const release = claimOverlayEntry(() => {});
      await tick();
      release();
      // The next one opens while the step back is still in flight
      await Promise.resolve();
    }
    claimOverlayEntry(() => {});
    await tick();
    await tick();
    expect(fake.position()).toBe(1);
    expect(fake.history.length).toBe(2);
    expect(pagePops).toBe(0);
  });

  it('steps off the entry before a link navigation pushes the next page', async () => {
    const { claimOverlayEntry } = await import('./overlay-history.client');
    claimOverlayEntry(() => {});
    const order: string[] = [];
    const event = navigation('push', () => order.push(`load at ${fake.position()}`));
    win.document.dispatchEvent(event);
    await event.loader();
    expect(order).toEqual(['load at 0']);
    expect(pagePops).toBe(0);
  });

  it('keeps the overlay and its entry when a navigation is prevented before loading', async () => {
    const { claimOverlayEntry } = await import('./overlay-history.client');
    let closed = 0;
    claimOverlayEntry(() => (closed += 1));
    win.document.dispatchEvent(navigation('push'));
    await tick();
    expect(fake.position()).toBe(1);
    await back();
    expect(closed).toBe(1);
    expect(pagePops).toBe(0);
  });

  it('lets go of the overlay on a replace navigation without stepping back', async () => {
    const { claimOverlayEntry } = await import('./overlay-history.client');
    let closed = 0;
    claimOverlayEntry(() => (closed += 1));
    const event = navigation('replace');
    win.document.dispatchEvent(event);
    await event.loader();
    await tick();
    expect(fake.position()).toBe(1);
    await back();
    expect(closed).toBe(0);
  });

  it('steps off an entry whose overlay is gone after a reload, so one Back leaves', async () => {
    await loadTab([{ index: 0 }, { index: 0, overlayEntry: true }]);
    await tick();
    expect(fake.position()).toBe(0);
    expect(pagePops).toBe(0);
  });
});
