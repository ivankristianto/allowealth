import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { PAGINATION_STEPS, pageForStep } from '@/lib/ui/pagination';

const GLOBALS = [
  'window',
  'document',
  'location',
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
let requested: Array<Record<string, string>>;

const control = (page: number) =>
  `<nav data-pagination data-current-page="${page}" data-total-pages="4">${PAGINATION_STEPS.map(
    (step) =>
      `<button data-pagination-step="${step}" ${pageForStep(step, { page, totalPages: 4 }) ? '' : 'disabled'}></button>`
  ).join('')}</nav>`;
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const step = (name: string) =>
  win.document.querySelector(`[data-pagination-step="${name}"]`) as unknown as HTMLElement;
const address = () => Object.fromEntries(new URLSearchParams(win.location.search));

beforeAll(async () => {
  saved = Object.fromEntries(GLOBALS.map((key) => [key, globals[key]]));
  win = new Window({ url: 'http://localhost/' });
  (win as unknown as { SyntaxError: typeof SyntaxError }).SyntaxError = SyntaxError;
  for (const key of GLOBALS) {
    if (key !== 'window' && key !== 'fetch') globals[key] = (win as any)[key];
  }
  globals.window = win;
  globals.fetch = async (url: string) => {
    const params = Object.fromEntries(new URL(url, 'http://localhost').searchParams);
    requested.push(params);
    return new Response(`<!-- PARTIAL:templates -->\n${control(Number(params.page ?? 1))}`);
  };
  await import('./RecurringPage.client');
});

beforeEach(() => {
  requested = [];
  win.history.replaceState(null, '', '/recurring?view=templates&type=expense');
  win.document.body.innerHTML = `
    <div id="recurring-page" data-initial-month="2026-03" data-currency="USD"></div>
    <a data-recurring-view="templates" href="/recurring?view=templates"></a>
    <a data-recurring-view="coverage" href="/recurring/forecast"></a>
    <div data-island-region="templates">${control(1)}</div>`;
  win.document.dispatchEvent(new win.Event('astro:page-load'));
});

afterEach(async () => {
  win.document.dispatchEvent(new win.Event('astro:before-swap'));
  await settle();
});

afterAll(async () => {
  await win.happyDOM.abort();
  Object.assign(globals, saved);
});

it('pages the Templates view in place and keeps its view, month, filters and currency', async () => {
  step('last').focus();
  step('last').click();
  await settle();

  const list = { view: 'templates', month: '2026-03', type: 'expense' };
  expect(address()).toEqual({ ...list, page: '4' });
  expect(requested).toEqual([
    { ...list, page: '4', _render: 'html', _partial: 'templates', currency: 'USD' },
  ]);
  expect(win.document.activeElement?.getAttribute('data-pagination-step')).toBe('previous');
});

it('returns to the page before without handing the step to the router', async () => {
  step('next').click();
  await settle();
  let routerSteps = 0;
  win.addEventListener('popstate', () => (routerSteps += 1));

  win.history.replaceState(null, '', '/recurring?view=templates&month=2026-03&type=expense');
  win.dispatchEvent(new win.Event('popstate'));
  await settle();

  expect(routerSteps).toBe(0);
  expect(win.document.querySelector('[data-pagination]')?.getAttribute('data-current-page')).toBe(
    '1'
  );
  const templates = win.document.querySelector('[data-recurring-view="templates"]');
  expect(templates?.getAttribute('href')).not.toContain('page=');
});

it('writes the list into the first address, so Back to it is recognised', async () => {
  const written: string[] = [];
  const pushState = win.history.pushState.bind(win.history);
  win.history.pushState = (...args) => {
    written.push(win.location.search);
    pushState(...args);
  };
  step('next').click();
  await settle();
  win.history.pushState = pushState;
  expect(written).toEqual(['?view=templates&type=expense&month=2026-03']);
});

it('adds one history entry for a page that fails to load and is retried', async () => {
  const entries = win.history.length;
  const respond = globals.fetch;
  globals.fetch = async () => new Response('', { status: 500 });
  step('next').click();
  await settle();
  globals.fetch = respond;
  step('next').click();
  await settle();

  expect(address().page).toBe('2');
  expect(win.document.querySelector('[data-pagination]')?.getAttribute('data-current-page')).toBe(
    '2'
  );
  expect(win.history.length - entries).toBe(1);
});
