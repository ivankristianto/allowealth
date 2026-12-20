import { afterEach, beforeEach, describe, expect, it, jest } from 'bun:test';
import { Window } from 'happy-dom';
import { classifyMove, releaseOutcome, SWIPE_OPEN_PX } from './TransactionSwipe.client';

describe('classifyMove', () => {
  it('waits until the finger passes the slop', () => {
    expect(classifyMove(-6, 4, false)).toBeNull();
  });

  it('locks to a left swipe only when the drag is clearly horizontal', () => {
    expect(classifyMove(-30, 5, false)).toBe('swipe');
    expect(classifyMove(-20, 18, false)).toBe('other');
    expect(classifyMove(4, 40, false)).toBe('other');
  });

  it('lets an open row be dragged back right, but not a closed one', () => {
    expect(classifyMove(30, 2, false)).toBe('other');
    expect(classifyMove(30, 2, true)).toBe('swipe');
  });
});

describe('releaseOutcome', () => {
  it('deletes only past 55% of the row width', () => {
    expect(releaseOutcome(-215, 390)).toBe('delete');
    expect(releaseOutcome(-214, 390)).toBe('open');
  });

  it('opens the actions past a short drag, and snaps shut otherwise', () => {
    expect(releaseOutcome(-SWIPE_OPEN_PX, 390)).toBe('open');
    expect(releaseOutcome(-57, 390)).toBe('open');
    expect(releaseOutcome(-40, 390)).toBe('close');
  });

  it('only opens a row that opts out of the full swipe, however far it is dragged', () => {
    expect(releaseOutcome(-390, 390, false)).toBe('open');
    expect(releaseOutcome(-40, 390, false)).toBe('close');
  });
});

describe('long press', () => {
  let testWindow: Window;
  let originals: Record<string, unknown>;
  const globalsUsed = ['window', 'document', 'Element', 'HTMLElement', 'CustomEvent'] as const;

  beforeEach(() => {
    originals = Object.fromEntries(globalsUsed.map((key) => [key, Reflect.get(globalThis, key)]));
    testWindow = new Window({ url: 'http://localhost/' });
    Object.assign(globalThis, {
      window: testWindow,
      document: testWindow.document,
      Element: testWindow.Element,
      HTMLElement: testWindow.HTMLElement,
      CustomEvent: testWindow.CustomEvent,
    });
    document.body.innerHTML = `
      <article data-transaction-card data-transaction-id="t1">
        <div data-swipe-row>
          <div data-swipe-content>
            <input type="checkbox" data-bulk-select="t1" />
            <button id="row" data-row-open>Milk</button>
          </div>
        </div>
      </article>`;
  });

  afterEach(() => {
    testWindow.close();
    Object.assign(globalThis, originals);
  });

  const touch = (type: string, target: EventTarget) =>
    target.dispatchEvent(
      new testWindow.PointerEvent(type, {
        bubbles: true,
        pointerId: 7,
        pointerType: 'touch',
        isPrimary: true,
        clientX: 200,
        clientY: 20,
      }) as unknown as Event
    );

  it('eats the click from lifting the finger, however long the hold', async () => {
    const { initTransactionSwipe, LONG_PRESS_EVENT } = await import('./TransactionSwipe.client');
    initTransactionSwipe();
    const row = document.getElementById('row') as unknown as HTMLElement;
    let pressed = 0;
    let clicks = 0;
    document.addEventListener(LONG_PRESS_EVENT, () => pressed++);
    row.addEventListener('click', () => clicks++);

    // Fake time covers the clicks too: the suppression window must start at the lift
    jest.useFakeTimers();
    try {
      touch('pointerdown', row);
      // Held well past the long press plus the old 400 ms click window
      jest.advanceTimersByTime(1000);
      expect(pressed).toBe(1);
      touch('pointerup', row);
      row.click();
      expect(clicks).toBe(0);

      // The next tap is a fresh one and gets through
      touch('pointerdown', row);
      touch('pointerup', row);
      row.click();
      expect(clicks).toBe(1);
    } finally {
      jest.useRealTimers();
    }
  });
});
