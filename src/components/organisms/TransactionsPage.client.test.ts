import { afterEach, beforeEach, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { PAGINATION_STEPS, pageForStep } from '@/lib/ui/pagination';

const GLOBALS = [
  'window',
  'document',
  'DOMParser',
  'Element',
  'HTMLElement',
  'Event',
  'CustomEvent',
  'fetch',
  'requestAnimationFrame',
] as const;
const globals = globalThis as unknown as Record<string, unknown>;

let win: Window;
let saved: Record<string, unknown>;
let requested: number[];
let respond: (page: number) => Response | Promise<Response>;

const control = (page: number, totalPages: number) =>
  `<nav data-pagination data-total="${totalPages * 25}" data-page-size="25" data-current-page="${page}" data-total-pages="${totalPages}">${PAGINATION_STEPS.map(
    (step) =>
      `<button data-pagination-step="${step}" ${pageForStep(step, { page, totalPages }) ? '' : 'disabled'}></button>`
  ).join('')}</nav>`;
const list = (page: number, totalPages: number) =>
  new Response(`<!-- PARTIAL:pagination -->\n${control(page, totalPages)}`);
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const press = (step: string) =>
  win.document.querySelector<any>(`[data-pagination-step="${step}"]`).click();
const shownPage = () =>
  win.document.querySelector('[data-pagination]')?.getAttribute('data-current-page');

beforeEach(async () => {
  saved = Object.fromEntries(GLOBALS.map((key) => [key, globals[key]]));
  win = new Window({ url: 'http://localhost/transactions' });
  (win as unknown as { SyntaxError: typeof SyntaxError }).SyntaxError = SyntaxError;
  for (const key of GLOBALS) {
    if (key !== 'window' && key !== 'fetch') globals[key] = (win as any)[key];
  }
  globals.window = win;
  requested = [];
  globals.fetch = async (url: string) => {
    const offset = Number(new URL(url, 'http://localhost').searchParams.get('offset'));
    requested.push(offset / 25 + 1);
    return respond(offset / 25 + 1);
  };
  const ssr = {
    transactions: [],
    pagination: { total: 300, limit: 25, offset: 0, page: 1, totalPages: 12 },
    summary: {},
    filters: {
      type: 'expense',
      search: '',
      user_id: '',
      category_id: '',
      category_ids: [],
      account_ids: [],
      month: '11-2026',
      page: 1,
    },
    categories: [],
    availableMonths: [],
    currency: 'USD',
    currentMonth: '11-2026',
  };
  win.document.body.innerHTML = `<div id="transactions-page"></div><div data-island-region="pagination">${control(1, 12)}</div>`;
  win.document
    .getElementById('transactions-page')!
    .setAttribute('data-ssr-data', JSON.stringify(ssr));
  const { initTransactionsPage } = await import('./TransactionsPage.client');
  initTransactionsPage();
});

afterEach(async () => {
  win.document.dispatchEvent(new win.Event('astro:before-swap'));
  await settle();
  await win.happyDOM.abort();
  Object.assign(globals, saved);
});

it('keeps the page on screen when a page fails to load, so the same step can be retried', async () => {
  respond = () => new Response('down', { status: 500 });
  press('last');
  await settle();
  expect(shownPage()).toBe('1');
  expect(new URLSearchParams(win.location.search).has('page')).toBe(false);

  respond = (page) => list(page, 12);
  press('last');
  await settle();
  expect(requested).toEqual([12, 12]);
  expect(shownPage()).toBe('12');
  expect(new URLSearchParams(win.location.search).get('page')).toBe('12');
});

it('adds one history entry for a page that loads, and none for one that fails', async () => {
  const entries = win.history.length;
  respond = () => new Response('down', { status: 500 });
  press('next');
  await settle();
  expect(win.history.length).toBe(entries);
  respond = (page) => list(page, 12);
  press('next');
  await settle();
  expect(win.history.length).toBe(entries + 1);
});

it('moves back to the last page when the list turns out shorter', async () => {
  respond = (page) => list(page, 10);
  press('last');
  await settle();
  expect(requested).toEqual([12, 10]);
  expect(new URLSearchParams(win.location.search).get('page')).toBe('10');
});
