import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';

/** A same-document history stack whose traversals fire popstate a tick later, as browsers do. */
function fakeHistory(win: Window) {
  const entries: unknown[] = [{ index: 0 }];
  let index = 0;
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

  beforeEach(async () => {
    originals = { window: globalThis.window, document: globalThis.document };
    win = new Window({ url: 'http://localhost/transactions' });
    fake = fakeHistory(win);
    Object.defineProperty(win, 'history', { value: fake.history });
    Object.assign(globalThis, { window: win, document: win.document });
    const { initOverlayHistory } = await import('./overlay-history.client');
    initOverlayHistory();
    pagePops = 0;
    win.addEventListener('popstate', () => (pagePops += 1));
  });

  afterEach(() => {
    win.close();
    Object.assign(globalThis, originals);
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
    const event = Object.assign(new win.Event('astro:before-preparation'), {
      navigationType: 'push',
      loader: async () => {
        order.push(`load at ${fake.position()}`);
      },
    });
    win.document.dispatchEvent(event);
    await (event as unknown as { loader: () => Promise<void> }).loader();
    expect(order).toEqual(['load at 0']);
    expect(pagePops).toBe(0);
  });
});
