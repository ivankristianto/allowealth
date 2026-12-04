import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { mockModuleForFile } from '@/lib/test-helpers/mock-module';
import { renderPartials } from '@/lib/islands/partials';
import * as realRenderer from '@/components/organisms/BudgetRenderer.client';

type Globals = Record<string, unknown>;

const GLOBAL_KEYS = ['window', 'document', 'DOMParser', 'HTMLElement'];
const updateMeta = mock((_json: string) => {});
const reinit = mock(() => {});

// The real renderers animate with motion, which happy-dom cannot run
mockModuleForFile('@/components/organisms/BudgetRenderer.client', realRenderer, () => ({
  announceToScreenReader: () => {},
  renderBudgetSummary: (region: HTMLElement, html: string) => (region.innerHTML = html),
  renderBudgetCards: (region: HTMLElement, html: string) => (region.innerHTML = html),
  renderBudgetAdvice: (region: HTMLElement, html: string) => (region.innerHTML = html),
  updateCategoryBudgetMeta: updateMeta,
  reinitializeEventHandlers: reinit,
}));

const { createBudgetOverviewIslands } = await import('./BudgetOverviewIslands.client');

describe('createBudgetOverviewIslands', () => {
  let saved: Globals;
  let originalFetch: typeof fetch;
  let win: Window;
  let pending: Array<(body: string) => void>;
  let urls: URL[];

  beforeEach(() => {
    saved = Object.fromEntries(GLOBAL_KEYS.map((key) => [key, (globalThis as Globals)[key]]));
    originalFetch = globalThis.fetch;
    win = new Window({ url: 'http://localhost/budget' });
    const globals = globalThis as Globals;
    globals.window = win;
    globals.document = win.document;
    globals.DOMParser = win.DOMParser;
    globals.HTMLElement = win.HTMLElement;
    updateMeta.mockClear();
    reinit.mockClear();

    pending = [];
    urls = [];
    globalThis.fetch = mock((input: RequestInfo | URL, init?: RequestInit) => {
      urls.push(new URL(String(input), 'http://localhost'));
      return new Promise<Response>((resolve, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('Aborted', 'AbortError'))
        );
        pending.push((body) => resolve(new Response(body)));
      });
    }) as unknown as typeof fetch;

    win.document.body.innerHTML = ['summary', 'copy-action', 'cards', 'table', 'advice']
      .map((name) => `<div data-island-region="${name}">old ${name}</div>`)
      .join('');
  });

  afterEach(() => {
    for (const key of GLOBAL_KEYS) (globalThis as Globals)[key] = saved[key];
    globalThis.fetch = originalFetch;
    win.close();
  });

  const region = (name: string) =>
    win.document.querySelector(`[data-island-region="${name}"]`) as unknown as HTMLElement;
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
  const body = (label: string) =>
    renderPartials({
      summary: `${label} summary`,
      'copy-action': `${label} copy`,
      cards: `${label} cards`,
      table: `${label} table`,
      advice: `${label} advice`,
      meta: JSON.stringify([{ id: label }]),
    });
  const period = () => ({ year: 2026, month: 11, currency: 'USD' as const });

  it('asks the overview route for the period in the active currency', async () => {
    const done = createBudgetOverviewIslands(period).refresh();
    await flush();
    const params = urls[0].searchParams;
    expect(urls[0].pathname).toBe('/api/budget/overview');
    expect([params.get('year'), params.get('month'), params.get('currency')]).toEqual([
      '2026',
      '11',
      'USD',
    ]);
    pending[0](body('new'));
    expect(await done).toBe(true);
    expect(region('copy-action').textContent).toBe('new copy');
    expect(updateMeta).toHaveBeenCalledWith(JSON.stringify([{ id: 'new' }]));
    expect(reinit).toHaveBeenCalledTimes(1);
  });

  // The old page cleared its loading state in `finally`, so an aborted reload un-dimmed the regions early
  it('keeps the regions busy when the first of two reloads is aborted', async () => {
    const islands = createBudgetOverviewIslands(period);
    const first = islands.refresh();
    const second = islands.refresh();

    expect(await first).toBe(false);
    expect(region('cards').hasAttribute('inert')).toBe(true);
    expect(region('summary').getAttribute('aria-busy')).toBe('true');
    expect(region('copy-action').hasAttribute('inert')).toBe(false);
    expect(updateMeta).not.toHaveBeenCalled();

    await flush();
    pending.at(-1)!(body('second'));
    expect(await second).toBe(true);
    expect(region('cards').hasAttribute('inert')).toBe(false);
    expect(region('cards').textContent).toBe('second cards');
    expect(updateMeta).toHaveBeenCalledTimes(1);
  });

  it('releases the regions without rendering when the page aborts', async () => {
    const islands = createBudgetOverviewIslands(period);
    const done = islands.refresh();
    islands.abort();
    expect(await done).toBe(false);
    expect(region('table').hasAttribute('inert')).toBe(false);
    expect(region('table').textContent).toBe('old table');
    expect(reinit).not.toHaveBeenCalled();
  });
});
