import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { PAGINATION_STEPS, pageForStep } from './pagination';
import {
  holdPaginationFocus,
  onPaginationHistory,
  pageFromClick,
  syncPaginationLinks,
} from './pagination.client';

function control(page: number, totalPages: number): string {
  const steps = PAGINATION_STEPS.map((step) =>
    pageForStep(step, { page, totalPages })
      ? `<a href="/old?page=9" data-pagination-step="${step}"><svg></svg></a>`
      : `<button disabled data-pagination-step="${step}"></button>`
  ).join('');
  return `<nav data-pagination data-current-page="${page}" data-total-pages="${totalPages}">${steps}</nav>`;
}

describe('pagination client', () => {
  let win: Window;
  let originals: Record<string, unknown>;
  let list: HTMLElement;

  const step = (name: string) =>
    list.querySelector<HTMLElement>(`[data-pagination-step="${name}"]`)!;
  const focusedStep = () =>
    (document.activeElement as HTMLElement | null)?.dataset.paginationStep ?? null;

  beforeEach(() => {
    originals = { window: globalThis.window, document: globalThis.document };
    win = new Window({ url: 'http://localhost/recurring?type=expense&view=calendar&page=3' });
    Object.assign(globalThis, { window: win, document: win.document });
    document.body.innerHTML = `<div id="list">${control(3, 7)}</div>`;
    list = document.getElementById('list')!;
  });

  afterEach(() => {
    win.close();
    Object.assign(globalThis, originals);
  });

  function click(name: string, init: Record<string, unknown> = {}) {
    let page: number | null = null;
    let prevented = false;
    list.addEventListener(
      'click',
      (event) => {
        page = pageFromClick(event, list);
        prevented = event.defaultPrevented;
        event.preventDefault();
      },
      { once: true }
    );
    const target = step(name).firstElementChild ?? step(name);
    target.dispatchEvent(
      new win.MouseEvent('click', { bubbles: true, cancelable: true, ...init }) as unknown as Event
    );
    return { page, prevented };
  }

  it('reads each step as a page and keeps the browser from following the link', () => {
    expect(PAGINATION_STEPS.map((name) => click(name))).toEqual(
      [1, 2, 4, 7].map((page) => ({ page, prevented: true }))
    );
  });

  it('leaves a click that opens a new tab to the browser', () => {
    expect(click('last', { metaKey: true })).toEqual({ page: null, prevented: false });
    expect(click('last', { ctrlKey: true })).toEqual({ page: null, prevented: false });
  });

  function pageFrom(name: string, page: number): string | null {
    step(name).focus();
    const restore = holdPaginationFocus(list);
    list.innerHTML = control(page, 7);
    restore();
    return focusedStep();
  }

  it('returns focus to the pressed control, or to its neighbour once it is disabled', () => {
    expect(pageFrom('next', 4)).toBe('next');
    expect(pageFrom('last', 7)).toBe('previous');
    expect(pageFrom('previous', 6)).toBe('previous');
    expect(pageFrom('first', 1)).toBe('next');
  });

  it('leaves focus alone once the reader has moved on', () => {
    document.body.insertAdjacentHTML('beforeend', '<input id="search">');
    const search = document.getElementById('search')!;
    step('next').focus();
    const restore = holdPaginationFocus(list);
    list.innerHTML = control(4, 7);
    search.focus();
    restore();
    expect(document.activeElement).toBe(search);
  });

  it('points the links at the address on screen', () => {
    syncPaginationLinks(list);
    expect(step('last').getAttribute('href')).toBe('/recurring?type=expense&view=calendar&page=7');
    expect(step('first').getAttribute('href')).toBe('/recurring?type=expense&view=calendar');
  });

  it('shows the page Back returns to, and leaves every other step to the router', () => {
    const listUrl = new URL(win.location.href);
    const shown: number[] = [];
    const stop = onPaginationHistory({
      currentUrl: () => listUrl,
      currentPage: () => 3,
      show: (page) => shown.push(page),
    });
    let routerSteps = 0;
    win.addEventListener('popstate', () => (routerSteps += 1));
    const arriveAt = (address: string) => {
      win.history.replaceState({}, '', address);
      win.dispatchEvent(new win.Event('popstate'));
    };

    arriveAt('/recurring?view=calendar&type=expense&page=2');
    expect({ shown, routerSteps }).toEqual({ shown: [2], routerSteps: 0 });
    arriveAt('/recurring?view=calendar&type=income&page=2');
    arriveAt('/dashboard');
    expect({ shown, routerSteps }).toEqual({ shown: [2], routerSteps: 2 });
    stop();
    arriveAt('/recurring?view=calendar&type=expense');
    expect({ shown, routerSteps }).toEqual({ shown: [2], routerSteps: 3 });
  });
});
