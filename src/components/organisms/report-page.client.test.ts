import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';

type Globals = Record<string, unknown>;

// bun-types leaves `.mock` off Mock<any>, so read recorded calls through this.
function callArg(fn: unknown, call = 0, arg = 0): unknown {
  return (fn as { mock: { calls: unknown[][] } }).mock.calls[call][arg];
}
// Region renderers receive (region, html)
const renderedHtml = (fn: unknown, call = 0) => callArg(fn, call, 1);
// Timers run on the happy-dom window so afterEach can cancel the screen reader cleanup
// timer before `document` is restored.
const GLOBAL_KEYS = [
  'window',
  'document',
  'Event',
  'CustomEvent',
  'MouseEvent',
  'HTMLElement',
  'setTimeout',
  'clearTimeout',
  'requestAnimationFrame',
];

describe('createReportPage', () => {
  let saved: Globals;
  let originalFetch: typeof fetch;
  let win: Window;
  let fetchMock: ReturnType<typeof mock>;
  let createReportPage: typeof import('./report-page.client').createReportPage;
  let openCategoryDrillDown: typeof import('./report-page.client').openCategoryDrillDown;

  function setResponse(html: string, ok = true) {
    fetchMock.mockImplementation(
      async () => new Response(html, { status: ok ? 200 : 500, statusText: ok ? 'OK' : 'Boom' })
    );
  }

  function requestedParams(call: number): URLSearchParams {
    const url = String(callArg(fetchMock, call));
    return new URL(url, 'http://localhost').searchParams;
  }

  function requestedPath(call: number): string {
    return new URL(String(callArg(fetchMock, call)), 'http://localhost').pathname;
  }

  async function flush() {
    for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  }

  beforeEach(async () => {
    saved = Object.fromEntries(GLOBAL_KEYS.map((key) => [key, (globalThis as Globals)[key]]));
    originalFetch = globalThis.fetch;

    win = new Window({ url: 'http://localhost/reports/income?range=monthly&period=2026-03' });
    (win as unknown as { SyntaxError: typeof SyntaxError }).SyntaxError = SyntaxError;
    const globals = globalThis as Globals;
    globals.window = win;
    globals.document = win.document;
    globals.Event = win.Event;
    globals.CustomEvent = win.CustomEvent;
    globals.MouseEvent = win.MouseEvent;
    globals.HTMLElement = win.HTMLElement;
    globals.setTimeout = win.setTimeout.bind(win);
    globals.clearTimeout = win.clearTimeout.bind(win);
    globals.requestAnimationFrame = win.requestAnimationFrame.bind(win);

    fetchMock = mock();
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    win.document.body.innerHTML = `
      <h1 data-header-subtitle></h1>
      <div data-report-page="income" data-api-endpoint="/api/reports/income" data-current-currency="USD">
        <div data-island-region="summary"></div>
        <div data-island-region="history"></div>
        <button type="button" data-view-details data-category-id="cat-1" data-category-name="Salary" data-spent="250" data-budget-limit="">Details</button>
      </div>
    `;

    ({ createReportPage, openCategoryDrillDown } = await import('./report-page.client'));
  });

  afterEach(async () => {
    win.document.dispatchEvent(new win.Event('astro:before-swap'));
    await win.happyDOM.abort();
    Object.assign(globalThis as Globals, saved);
    globalThis.fetch = originalFetch;
  });

  function createIncomePage(overrides: Partial<Parameters<typeof createReportPage>[0]> = {}) {
    const renderSummary = mock();
    const renderHistory = mock();
    const page = createReportPage({
      selector: '[data-report-page="income"]',
      endpoint: '/api/reports/fallback',
      regions: {
        summary: { render: renderSummary },
        history: { render: renderHistory },
      },
      messages: { updated: 'income report updated', loadError: 'Failed to load income data.' },
      ...overrides,
    });
    return { page, renderSummary, renderHistory };
  }

  it('reads range, period and currency on init and labels the header', () => {
    const { page } = createIncomePage();

    expect(page.state).toEqual({ range: 'monthly', period: '2026-03', currency: 'USD' });
    expect(win.document.querySelector('[data-header-subtitle]')?.textContent).toBe('March 2026');
  });

  it('fetches all partials from the page endpoint when the period changes', async () => {
    const { renderSummary, renderHistory } = createIncomePage();
    setResponse('<!-- PARTIAL:summary -->\n<p>sum</p>\n<!-- PARTIAL:history -->\n<p>hist</p>');

    win.dispatchEvent(new win.CustomEvent('reportPeriodChange', { detail: { period: '2026-04' } }));
    await flush();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(requestedPath(0)).toBe('/api/reports/income');
    const params = requestedParams(0);
    expect(params.get('_render')).toBe('html');
    expect(params.get('_partial')).toBe('all');
    expect(params.get('period')).toBe('2026-04');
    expect(params.get('currency')).toBe('USD');
    expect(params.get('page')).toBeNull();
    expect(renderedHtml(renderSummary)).toContain('sum');
    expect(renderedHtml(renderHistory)).toContain('hist');
    expect(win.document.querySelector('[role="status"]')?.textContent).toBe(
      'April 2026, USD: income report updated'
    );
    expect(win.location.search).toContain('period=2026-04');
    expect(win.document.querySelector('[data-header-subtitle]')?.textContent).toBe('April 2026');
  });

  it('gives a page of the history its own entry, and Back restores the page before', async () => {
    const { page, renderHistory } = createIncomePage();
    const history = win.document.querySelector('[data-island-region="history"]')!;
    history.innerHTML = '<p>page 1</p>';
    page.remember();
    const entryState = () => win.history.state as unknown as { reportEntry: number };
    const firstEntry = entryState();
    setResponse('<!-- PARTIAL:history -->\n<p>page 3</p>');

    await page.refresh(
      'history',
      ['history'],
      { announce: 'loaded', loadError: 'failed' },
      { page: '3' },
      { historyPage: 3 }
    );
    expect(new URLSearchParams(win.location.search).get('history_page')).toBe('3');
    expect(requestedParams(0).get('page')).toBe('3');
    expect(entryState().reportEntry).not.toBe(firstEntry.reportEntry);

    const back = new win.Event('popstate');
    Object.defineProperty(back, 'state', { value: firstEntry });
    win.dispatchEvent(back);
    expect(renderedHtml(renderHistory, 1)).toContain('page 1');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('starts a new period on the first page of the history', async () => {
    win.history.replaceState(null, '', '/reports/income?period=2026-03&history_page=4');
    createIncomePage();
    expect(win.location.search).toContain('history_page=4');
    setResponse('<!-- PARTIAL:summary -->\n<p>sum</p>\n<!-- PARTIAL:history -->\n<p>hist</p>');
    win.dispatchEvent(new win.CustomEvent('reportPeriodChange', { detail: { period: '2026-04' } }));
    await flush();
    expect(win.location.search).toContain('period=2026-04');
    expect(win.location.search).not.toContain('history_page');
  });

  it('switches the range after both required regions arrive in one response', async () => {
    const { page } = createIncomePage();
    let finish: ((response: Response) => void) | undefined;
    fetchMock.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          finish = resolve;
        })
    );

    win.dispatchEvent(new win.CustomEvent('reportRangeChange', { detail: { range: 'yearly' } }));
    await flush();
    expect(page.state.range).toBe('monthly');
    expect(win.location.search).toContain('period=2026-03');
    expect(requestedParams(0).get('_partial')).toBe('all');
    expect(requestedParams(0).get('range')).toBe('yearly');

    finish?.(
      new Response('<!-- PARTIAL:summary -->\n<p>sum</p>\n<!-- PARTIAL:history -->\n<p>hist</p>')
    );
    await flush();
    expect(page.state.period).toBe('2026');
    expect(win.location.search).toContain('range=yearly');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rejects an incomplete response before swapping any content', async () => {
    const { page, renderSummary } = createIncomePage();
    setResponse('<!-- PARTIAL:summary -->\n<p>sum</p>');
    win.dispatchEvent(new win.CustomEvent('reportRangeChange', { detail: { range: 'yearly' } }));
    await flush();
    expect(page.state.period).toBe('2026-03');
    expect(win.location.search).toContain('range=monthly');
    expect(renderSummary).not.toHaveBeenCalled();
  });

  it('clears loading states when the request fails', async () => {
    const { page, renderSummary } = createIncomePage();
    setResponse('nope', false);

    win.dispatchEvent(new win.CustomEvent('reportPeriodChange', { detail: { period: '2026-05' } }));
    await flush();

    expect(renderSummary).not.toHaveBeenCalled();
    expect(page.state.period).toBe('2026-03');
    expect(win.location.search).toContain('period=2026-03');
    const summary = win.document.querySelector('[data-island-region="summary"]');
    expect(summary?.hasAttribute('aria-busy')).toBe(false);
    expect(summary?.hasAttribute('inert')).toBe(false);
  });

  it('keeps the latest period when an older response arrives last', async () => {
    const { renderSummary } = createIncomePage();
    const pending: Array<(html: string) => void> = [];
    fetchMock.mockImplementation(
      () => new Promise((resolve) => pending.push((html) => resolve(new Response(html))))
    );

    win.dispatchEvent(new win.CustomEvent('reportPeriodChange', { detail: { period: '2026-02' } }));
    win.dispatchEvent(new win.CustomEvent('reportPeriodChange', { detail: { period: '2026-01' } }));
    await flush();
    expect(pending).toHaveLength(2);

    pending[1](
      '<!-- PARTIAL:summary -->\n<p>january</p>\n<!-- PARTIAL:history -->\n<p>history</p>'
    );
    await flush();
    pending[0](
      '<!-- PARTIAL:summary -->\n<p>february</p>\n<!-- PARTIAL:history -->\n<p>history</p>'
    );
    await flush();

    expect(renderSummary).toHaveBeenCalledTimes(1);
    expect(renderedHtml(renderSummary)).toContain('january');
  });

  it('falls back to the configured endpoint and skips pages whose root is missing', async () => {
    win.document.querySelector('[data-report-page]')?.removeAttribute('data-api-endpoint');
    createIncomePage();
    createIncomePage({ selector: '[data-report-page="overview"]', endpoint: '/api/other' });
    setResponse('');

    win.dispatchEvent(new win.CustomEvent('reportPeriodChange', { detail: { period: '2026-06' } }));
    await flush();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(requestedPath(0)).toBe('/api/reports/fallback');
  });

  it('stops listening after astro:before-swap', async () => {
    createIncomePage();
    win.document.dispatchEvent(new win.Event('astro:before-swap'));

    win.dispatchEvent(new win.CustomEvent('reportPeriodChange', { detail: { period: '2026-07' } }));
    await flush();

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reloads one region on its own, leaving the others usable', async () => {
    const { page, renderSummary, renderHistory } = createIncomePage();
    const pending: Array<(html: string) => void> = [];
    fetchMock.mockImplementation(
      () => new Promise((resolve) => pending.push((html) => resolve(new Response(html))))
    );

    const done = page.refresh('history', ['history'], {
      announce: 'Transaction history page 2 loaded',
      loadError: 'Failed to load transaction history.',
    });
    await flush();
    const region = (name: string) =>
      win.document.querySelector(`[data-island-region="${name}"]`) as unknown as HTMLElement;
    expect(region('history').hasAttribute('inert')).toBe(true);
    expect(region('summary').hasAttribute('inert')).toBe(false);
    expect(requestedParams(0).get('_partial')).toBe('history');

    pending[0]('<!-- PARTIAL:history -->\n<p>page 2</p>');
    await done;

    expect(renderedHtml(renderHistory)).toContain('page 2');
    expect(renderSummary).not.toHaveBeenCalled();
    expect(region('history').hasAttribute('inert')).toBe(false);
  });

  it('restores the history page for the specific visit when URLs repeat', async () => {
    const { page, renderHistory } = createIncomePage();
    renderHistory.mockImplementation((element: HTMLElement, html: string) => {
      element.innerHTML = html;
    });
    const firstVisit = win.history.state;
    setResponse('<!-- PARTIAL:history -->\n<p>Page 2</p>');
    await page.refresh(
      'history',
      ['history'],
      { announce: 'Page 2', loadError: 'Unavailable' },
      { page: '2' }
    );
    expect(requestedParams(0).get('page')).toBe('2');

    setResponse('<!-- PARTIAL:summary -->\n<p>Total</p>\n<!-- PARTIAL:history -->\n<p>Page 1</p>');
    win.dispatchEvent(new win.CustomEvent('reportPeriodChange', { detail: { period: '2026-02' } }));
    await flush();
    win.dispatchEvent(new win.CustomEvent('reportPeriodChange', { detail: { period: '2026-03' } }));
    await flush();
    const history = win.document.querySelector('[data-island-region=history]');
    expect(history?.textContent).toBe('Page 1');

    win.dispatchEvent(new win.PopStateEvent('popstate', { state: firstVisit }));
    expect(history?.textContent).toBe('Page 2');
  });

  it('opens the drill-down with the current period and currency', () => {
    const opened = mock();
    win.document.addEventListener('open-category-drilldown', (event) => opened(event));
    createIncomePage({ clickHandlers: [openCategoryDrillDown] });

    (win.document.querySelector('[data-view-details]') as unknown as HTMLElement).click();

    const detail = (callArg(opened) as CustomEvent).detail;
    expect(detail).toMatchObject({
      categoryId: 'cat-1',
      categoryName: 'Salary',
      spent: '250',
      budgetLimit: null,
      period: '2026-03',
      currency: 'USD',
    });
  });
});
