import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { renderPartials } from './partials';

type Globals = Record<string, unknown>;
type Deferred = { resolve: (body: string) => void; reject: (error: unknown) => void };

const GLOBAL_KEYS = ['window', 'document', 'DOMParser', 'HTMLElement'];

// Same responsive shape as TransactionSummaryPartial: phone strip below md, card grid from md.
function summaryPartial(expenses: number): string {
  return `
    <dl id="summary-cards-container-mobile" class="grid md:hidden" data-summary-container>
      <dd data-amount="${expenses}">${expenses}</dd>
    </dl>
    <div id="summary-cards-container" class="hidden md:grid" data-summary-container>
      <div data-summary-card="expenses">${expenses}</div>
    </div>`;
}

describe('createIslandGroup', () => {
  let saved: Globals;
  let originalFetch: typeof fetch;
  let win: Window;
  let pending: Deferred[];
  let urls: URL[];
  let islands: typeof import('./island-group.client');

  beforeEach(async () => {
    saved = Object.fromEntries(GLOBAL_KEYS.map((key) => [key, (globalThis as Globals)[key]]));
    originalFetch = globalThis.fetch;
    win = new Window({ url: 'http://localhost/transactions' });
    const globals = globalThis as Globals;
    globals.window = win;
    globals.document = win.document;
    globals.DOMParser = win.DOMParser;
    globals.HTMLElement = win.HTMLElement;

    pending = [];
    urls = [];
    globalThis.fetch = mock((input: RequestInfo | URL, init?: RequestInit) => {
      urls.push(new URL(String(input), 'http://localhost'));
      return new Promise<Response>((resolve, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('Aborted', 'AbortError'))
        );
        pending.push({ resolve: (body) => resolve(new Response(body)), reject });
      });
    }) as unknown as typeof fetch;

    win.document.body.innerHTML = `
      <div data-island-skeleton="summary" hidden></div>
      <div id="transaction-summary" data-island-region="summary">${summaryPartial(500)}</div>
      <div data-island-skeleton="list" data-island-skeleton-mode="empty" hidden></div>
      <div id="transaction-list" data-island-region="list"><p>old rows</p></div>
      <div data-island-region="pagination"><nav id="pagination-container">1</nav></div>`;

    islands = await import('./island-group.client');
  });

  afterEach(() => {
    for (const key of GLOBAL_KEYS) (globalThis as Globals)[key] = saved[key];
    globalThis.fetch = originalFetch;
    win.close();
  });

  const doc = () => win.document;
  const region = (name: string) => doc().querySelector(`[data-island-region="${name}"]`)!;
  const skeleton = (name: string) => doc().querySelector(`[data-island-skeleton="${name}"]`)!;
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

  function group(renderList?: (el: HTMLElement, html: string) => void) {
    return islands.createIslandGroup({
      endpoint: '/api/transactions',
      regions: {
        list: renderList ? { render: renderList } : {},
        summary: {},
        pagination: { busy: false },
      },
      currency: () => 'USD',
    });
  }

  function body(expenses: number, rows = `<p>${expenses} rows</p>`) {
    return renderPartials({
      summary: summaryPartial(expenses),
      list: rows,
      pagination: `<nav id="pagination-container">${expenses}</nav>`,
    });
  }

  it('sends the render params and the active currency with the page params', async () => {
    const islandGroup = group();
    const done = islandGroup.refresh(new URLSearchParams({ type: 'expense', _currency: 'USD' }));
    await flush();

    const params = urls[0].searchParams;
    expect(urls[0].pathname).toBe('/api/transactions');
    expect(params.get('_render')).toBe('html');
    expect(params.get('_partial')).toBe('all');
    expect(params.get('currency')).toBe('USD');
    expect(params.get('type')).toBe('expense');

    pending[0].resolve(body(100));
    await done;
  });

  it('marks busy regions with attributes only, never classes on the responsive markup', async () => {
    const done = group().refresh(new URLSearchParams());

    expect(region('summary').hasAttribute('inert')).toBe(true);
    expect(region('summary').getAttribute('aria-busy')).toBe('true');
    expect(region('summary').hasAttribute('hidden')).toBe(false);
    expect(skeleton('summary').hasAttribute('hidden')).toBe(false);
    expect(region('pagination').hasAttribute('inert')).toBe(false);

    await flush();
    pending[0].resolve(body(100));
    await done;

    expect(region('summary').hasAttribute('inert')).toBe(false);
    expect(region('summary').hasAttribute('aria-busy')).toBe(false);
    expect(skeleton('summary').hasAttribute('hidden')).toBe(true);
    expect(skeleton('list').hasAttribute('hidden')).toBe(true);
    const grid = doc().getElementById('summary-cards-container')!;
    expect(grid.className).toBe('hidden md:grid');
    expect(doc().getElementById('summary-cards-container-mobile')!.className).toBe(
      'grid md:hidden'
    );
  });

  it('replaces each region in full, so two reloads leave one strip and one grid', async () => {
    const islandGroup = group();
    for (const expenses of [100, 400]) {
      const done = islandGroup.refresh(new URLSearchParams());
      await flush();
      pending.at(-1)!.resolve(body(expenses));
      await done;
    }

    expect(doc().querySelectorAll('[data-summary-container]')).toHaveLength(2);
    expect(doc().querySelector('[data-amount]')?.getAttribute('data-amount')).toBe('400');
    expect(region('list').textContent).toBe('400 rows');
    expect(doc().querySelectorAll('#pagination-container')).toHaveLength(1);
    expect(doc().getElementById('pagination-container')?.textContent).toBe('400');
  });

  it('busies and renders every copy of a region the layout paints twice', async () => {
    doc().body.insertAdjacentHTML(
      'beforeend',
      '<header><div data-island-region="summary">header copy</div></header>'
    );
    const done = group().refresh(new URLSearchParams(), { regions: ['summary'] });
    const copies = Array.from(doc().querySelectorAll('[data-island-region="summary"]'));
    expect(copies).toHaveLength(2);
    expect(copies.every((copy) => copy.hasAttribute('inert'))).toBe(true);

    await flush();
    pending[0].resolve(body(700));
    await done;

    expect(copies.every((copy) => !copy.hasAttribute('inert'))).toBe(true);
    expect(
      copies.map((copy) => copy.querySelector('[data-amount]')?.getAttribute('data-amount'))
    ).toEqual(['700', '700']);
  });

  it('lets a refresh from a second route take a region over from the first', async () => {
    const islandGroup = group();
    const monthly = islandGroup.refresh(new URLSearchParams(), { regions: ['list'] });
    const trends = islandGroup.refresh(new URLSearchParams(), {
      regions: ['list'],
      endpoint: '/api/transactions/trends',
    });
    await flush();
    expect(urls.map((url) => url.pathname)).toEqual([
      '/api/transactions',
      '/api/transactions/trends',
    ]);

    pending[1].resolve(renderPartials({ list: '<p>trends</p>' }));
    await trends;
    pending[0].resolve(renderPartials({ list: '<p>monthly</p>' }));

    expect(await monthly).toEqual({ status: 'superseded' });
    expect(region('list').textContent).toBe('trends');
  });

  it('hands a region to its custom renderer', async () => {
    const renderList = mock((el: HTMLElement, html: string) => {
      el.setAttribute('data-rendered', html);
    });
    const done = group(renderList).refresh(new URLSearchParams());
    await flush();
    pending[0].resolve(body(100));
    await done;

    expect(renderList).toHaveBeenCalledTimes(1);
    expect(region('list').getAttribute('data-rendered')).toBe('<p>100 rows</p>');
  });

  it('lets only the latest request render or clear the loading state', async () => {
    const islandGroup = group();
    const older = islandGroup.refresh(new URLSearchParams({ month: '10' }));
    await flush();
    const newer = islandGroup.refresh(new URLSearchParams({ month: '11' }));
    await flush();

    expect(await older).toEqual({ status: 'superseded' });
    // The superseded request must not have cleared the newer one's loading state
    expect(region('summary').hasAttribute('inert')).toBe(true);
    expect(skeleton('summary').hasAttribute('hidden')).toBe(false);

    pending[1].resolve(body(200));
    expect((await newer).status).toBe('rendered');
    expect(region('list').textContent).toBe('200 rows');
    expect(region('summary').hasAttribute('inert')).toBe(false);
  });

  it('ignores an older response that resolves after the newer one', async () => {
    // Abort would normally reject the older fetch; a server that answers anyway must still lose
    globalThis.fetch = mock((input: RequestInfo | URL) => {
      urls.push(new URL(String(input), 'http://localhost'));
      return new Promise<Response>((resolve, reject) =>
        pending.push({ resolve: (text) => resolve(new Response(text)), reject })
      );
    }) as unknown as typeof fetch;

    const islandGroup = group();
    const older = islandGroup.refresh(new URLSearchParams());
    await flush();
    const newer = islandGroup.refresh(new URLSearchParams());
    await flush();

    pending[1].resolve(body(200));
    await newer;
    pending[0].resolve(body(100));
    expect(await older).toEqual({ status: 'superseded' });
    expect(region('list').textContent).toBe('200 rows');
  });

  it('keeps a request alive while it still owns one of its regions', async () => {
    const islandGroup = group();
    const all = islandGroup.refresh(new URLSearchParams());
    await flush();
    const listOnly = islandGroup.refresh(new URLSearchParams(), {
      regions: ['list'],
      partial: 'list',
    });
    await flush();

    pending[0].resolve(body(100));
    expect((await all).status).toBe('rendered');
    // The first request still owned the summary, so it rendered it, but left the list alone
    expect(doc().querySelector('[data-amount]')?.getAttribute('data-amount')).toBe('100');
    expect(region('list').textContent).toBe('old rows');
    expect(region('list').hasAttribute('inert')).toBe(true);

    pending[1].resolve(renderPartials({ list: '<p>list only</p>' }));
    await listOnly;
    expect(region('list').textContent).toBe('list only');
    expect(region('list').hasAttribute('inert')).toBe(false);
  });

  it('throws for the latest request and clears its loading state', async () => {
    globalThis.fetch = mock(
      async () => new Response('Boom', { status: 500 })
    ) as unknown as typeof fetch;

    await expect(group().refresh(new URLSearchParams())).rejects.toThrow('Boom');
    expect(region('summary').hasAttribute('inert')).toBe(false);
    expect(skeleton('list').hasAttribute('hidden')).toBe(true);
  });

  it('reports an aborted request as superseded, not as an error', async () => {
    const islandGroup = group();
    const done = islandGroup.refresh(new URLSearchParams());
    await flush();
    islandGroup.abort();

    expect(await done).toEqual({ status: 'superseded' });
    expect(region('summary').hasAttribute('inert')).toBe(false);
  });

  it('leaves a region alone when the response has no partial for it', async () => {
    const done = group().refresh(new URLSearchParams());
    await flush();
    pending[0].resolve(renderPartials({ list: '<p>new</p>' }));
    await done;

    expect(doc().querySelector('[data-amount]')?.getAttribute('data-amount')).toBe('500');
    expect(region('summary').hasAttribute('inert')).toBe(false);
  });

  it('keeps old rows in place, with no in-flow skeleton above them', async () => {
    const done = group().refresh(new URLSearchParams());

    expect(region('list').hasAttribute('inert')).toBe(true);
    expect(region('list').hasAttribute('hidden')).toBe(false);
    expect(skeleton('list').hasAttribute('hidden')).toBe(true);

    await flush();
    pending[0].resolve(body(100));
    await done;
    expect(skeleton('list').hasAttribute('hidden')).toBe(true);
  });

  it('puts the in-flow skeleton in place of an empty region until the rows arrive', async () => {
    region('list').innerHTML = '<div id="empty-state" data-island-empty>No matches</div>';
    const done = group().refresh(new URLSearchParams());

    expect(skeleton('list').hasAttribute('hidden')).toBe(false);
    expect(region('list').hasAttribute('hidden')).toBe(true);

    await flush();
    pending[0].resolve(body(100));
    await done;
    expect(skeleton('list').hasAttribute('hidden')).toBe(true);
    expect(region('list').hasAttribute('hidden')).toBe(false);
    expect(region('list').textContent).toBe('100 rows');
  });

  it('shows the in-flow skeleton for a region with no content yet', async () => {
    region('list').innerHTML = '';
    const done = group().refresh(new URLSearchParams());

    expect(skeleton('list').hasAttribute('hidden')).toBe(false);
    expect(region('list').hasAttribute('hidden')).toBe(true);

    await flush();
    pending[0].resolve(body(100));
    await done;
    expect(region('list').hasAttribute('hidden')).toBe(false);
  });

  it('gives an empty region back when its reload fails or is aborted', async () => {
    region('list').innerHTML = '<div data-island-empty>No matches</div>';
    const islandGroup = group();
    const done = islandGroup.refresh(new URLSearchParams());
    await flush();
    islandGroup.abort();
    await done;
    expect(region('list').hasAttribute('hidden')).toBe(false);
    expect(skeleton('list').hasAttribute('hidden')).toBe(true);

    globalThis.fetch = mock(
      async () => new Response('Boom', { status: 500 })
    ) as unknown as typeof fetch;
    await expect(group().refresh(new URLSearchParams())).rejects.toThrow('Boom');
    expect(region('list').hasAttribute('hidden')).toBe(false);
    expect(skeleton('list').hasAttribute('hidden')).toBe(true);
  });
});
