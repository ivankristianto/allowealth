import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';

const MONTHS = ['January 2031', 'February 2031', 'March 2031'];

describe('schedule month sheet', () => {
  const keys = [
    'window',
    'document',
    'history',
    'location',
    'Element',
    'HTMLElement',
    'HTMLButtonElement',
    'HTMLDialogElement',
    'MouseEvent',
    'KeyboardEvent',
    'TouchEvent',
  ];
  const saved: Record<string, unknown> = {};
  let testWindow: Window;
  let controller: AbortController;
  let mod: typeof import('./ScheduleMonthSheet.client');
  let routerSawPrevented: boolean[];

  beforeEach(async () => {
    for (const key of keys) saved[key] = (globalThis as Record<string, unknown>)[key];
    testWindow = new Window({ url: 'http://localhost/schedule?year=2031', width: 390 });
    (testWindow as unknown as { matchMedia: unknown }).matchMedia = () => ({
      matches: true,
      addEventListener() {},
      removeEventListener() {},
    });
    Object.assign(globalThis, {
      window: testWindow,
      document: testWindow.document,
      history: testWindow.history,
      location: testWindow.location,
      Element: testWindow.Element,
      HTMLElement: testWindow.HTMLElement,
      HTMLButtonElement: testWindow.HTMLButtonElement,
      HTMLDialogElement: testWindow.HTMLDialogElement,
      MouseEvent: testWindow.MouseEvent,
      KeyboardEvent: testWindow.KeyboardEvent,
      TouchEvent: testWindow.TouchEvent,
    });
    const bars = MONTHS.map(
      (_, index) => `<a href="/schedule?m=${index}" data-ribbon-index="${index}">${index}</a>`
    ).join('');
    const slides = MONTHS.map(
      (label, index) =>
        `<section data-month-slide="${index}" data-month-label="${label}" ${index === 0 ? '' : 'hidden'}>${label}</section>`
    ).join('');
    testWindow.document.body.innerHTML = `
      <nav>${bars}</nav>
      <dialog id="schedule-month-sheet">
        <div data-month-sheet-handle>
          <button type="button" data-month-sheet-step="-1"></button>
          <h2 data-month-sheet-title></h2>
          <button type="button" data-month-sheet-step="1"></button>
        </div>
        <div>${MONTHS.map((_, index) => `<span data-month-sheet-jump="${index}"></span>`).join('')}</div>
        <div data-month-sheet-track>${slides}</div>
      </dialog>`;
    routerSawPrevented = [];
    testWindow.document.addEventListener('click', (event) =>
      routerSawPrevented.push(event.defaultPrevented)
    );
    mod = await import('./ScheduleMonthSheet.client');
    controller = new AbortController();
    mod.initMonthSheet(controller.signal);
  });

  afterEach(() => {
    controller.abort();
    testWindow.happyDOM.abort();
    Object.assign(globalThis, saved);
  });

  const sheet = () => document.getElementById('schedule-month-sheet') as HTMLDialogElement;
  const title = () => sheet().querySelector('[data-month-sheet-title]')?.textContent;
  const step = (direction: '-1' | '1') =>
    sheet().querySelector<HTMLButtonElement>(`[data-month-sheet-step="${direction}"]`)!;
  const marked = () =>
    Array.from(document.querySelectorAll('[data-sheet-month]')).map((bar) =>
      bar.getAttribute('data-ribbon-index')
    );
  const tapBar = (index: number) => {
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    document.querySelector(`[data-ribbon-index="${index}"]`)!.dispatchEvent(click);
    return click;
  };
  const swipe = (dx: number, dy = 0, on: Element = sheet()) => {
    const at = (x: number, y: number) => [{ clientX: x, clientY: y, identifier: 0, target: on }];
    const fire = (type: string, x: number, y: number) =>
      on.dispatchEvent(
        new TouchEvent(type, {
          bubbles: true,
          touches: type === 'touchend' ? [] : at(x, y),
          changedTouches: at(x, y),
        } as unknown as TouchEventInit)
      );
    fire('touchstart', 200, 300);
    fire('touchmove', 200 + dx / 2, 300 + dy / 2);
    fire('touchmove', 200 + dx, 300 + dy);
    fire('touchend', 200 + dx, 300 + dy);
  };

  it('opens on the tapped bar instead of following its link, and marks that bar', () => {
    const click = tapBar(1);
    expect(click.defaultPrevented).toBe(true);
    expect(routerSawPrevented).toEqual([true]);
    expect(sheet().open).toBe(true);
    expect(title()).toBe('February 2031');
    expect(marked()).toEqual(['1']);
    expect(step('-1').getAttribute('aria-label')).toBe('Show January 2031');
    expect(step('1').getAttribute('aria-label')).toBe('Show March 2031');
  });

  it('the buttons and arrow keys move between months and stop at the year ends', () => {
    tapBar(0);
    expect(step('-1').disabled).toBe(true);
    step('1').click();
    expect(title()).toBe('February 2031');
    sheet().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(title()).toBe('March 2031');
    expect(step('1').disabled).toBe(true);
    expect(marked()).toEqual(['2']);
    sheet().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(title()).toBe('February 2031');
  });

  it('a sideways swipe turns the month; a short or vertical drag does not', () => {
    tapBar(1);
    swipe(-80);
    expect(title()).toBe('March 2031');
    swipe(80);
    expect(title()).toBe('February 2031');
    swipe(30);
    expect(title()).toBe('February 2031');
    swipe(10, 120);
    expect(title()).toBe('February 2031');
    expect(sheet().open).toBe(true);
  });

  it('a bar in the sheet strip jumps to its month', () => {
    tapBar(0);
    sheet().querySelector<HTMLElement>('[data-month-sheet-jump="2"]')!.click();
    expect(title()).toBe('March 2031');
    expect(
      Array.from(sheet().querySelectorAll('[data-month-sheet-jump][data-current]')).map((bar) =>
        bar.getAttribute('data-month-sheet-jump')
      )
    ).toEqual(['2']);
  });

  it('a modified click on a bar keeps the link behaviour', () => {
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true });
    document.querySelector('[data-ribbon-index="1"]')!.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(false);
    expect(sheet().open).toBe(false);
  });

  it('focus leaves a step button that turns disabled', () => {
    tapBar(1);
    step('1').focus();
    step('1').click();
    expect(step('1').disabled).toBe(true);
    expect(document.activeElement).toBe(step('-1'));
  });

  it('on the top edge a sideways swipe turns the month and a downward swipe closes', () => {
    tapBar(1);
    const handle = sheet().querySelector('[data-month-sheet-handle]')!;
    swipe(-80, 0, handle);
    expect(title()).toBe('March 2031');
    expect(sheet().open).toBe(true);
    swipe(0, 200, handle);
    expect(sheet().open).toBe(false);
  });

  it('Back has an entry while the sheet is open, and closing gives it up', async () => {
    tapBar(0);
    expect((history.state as Record<string, unknown> | null)?.overlayEntry).toBe(true);
    sheet().close();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect((history.state as Record<string, unknown> | null)?.overlayEntry).toBeUndefined();
  });

  it('closing clears the ribbon mark', () => {
    tapBar(2);
    sheet().close();
    expect(marked()).toEqual([]);
  });
});
