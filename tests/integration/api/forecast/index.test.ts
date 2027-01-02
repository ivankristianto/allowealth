import { afterEach, beforeAll, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { accountService, workspaceMetaService } from '@/services';
import { parsePartials } from '@/lib/islands/partials';

let GET: any;

const originalGetSettings = workspaceMetaService.getSettings;
const originalFindForForecast = accountService.findAllWithHistoryForForecast;

function htmlContext() {
  // The page sends its currency on every reload; the route still uses the workspace's
  const url = new URL('http://localhost/api/forecast?_render=html&_partial=all&currency=IDR');
  return {
    url,
    request: new Request(url, { headers: { 'X-Requested-With': 'XMLHttpRequest' } }),
    locals: { user: { id: 'user-1', workspaceId: 'ws-1', role: 'member' }, perf: undefined },
  } as any;
}

// bun cannot render .astro files, so each partial renders as the JSON of its props
async function renderedProps() {
  const renderToString = spyOn(AstroContainer.prototype, 'renderToString').mockImplementation(
    async (_component: unknown, options?: { props?: unknown }) => JSON.stringify(options?.props)
  );
  try {
    const response = await GET(htmlContext());
    const parts = parsePartials(await response.text());
    const props = Object.fromEntries(
      Object.entries(parts).map(([name, html]) => [name, JSON.parse(html)])
    );
    return { status: response.status, props };
  } finally {
    renderToString.mockRestore();
  }
}

describe('GET /api/forecast?_render=html', () => {
  beforeAll(async () => {
    ({ GET } = await import('@/pages/api/forecast/index'));
  });

  beforeEach(() => {
    workspaceMetaService.getSettings = mock(async () => ({
      currency: 'USD',
      forecastMonthlyTopup: 0,
      forecastAnnualRate: 7,
    })) as any;
  });

  afterEach(() => {
    workspaceMetaService.getSettings = originalGetSettings;
    accountService.findAllWithHistoryForForecast = originalFindForForecast;
  });

  it('renders every /forecast region from one forecast, in the workspace currency', async () => {
    accountService.findAllWithHistoryForForecast = mock(async () => []) as any;

    const { status, props } = await renderedProps();

    expect(status).toBe(200);
    expect(Object.keys(props).sort()).toEqual([
      'assumptions',
      'gains',
      'ledger',
      'summary',
      'trajectory',
    ]);
    expect(accountService.findAllWithHistoryForForecast).toHaveBeenCalledWith('ws-1', 'USD');
    for (const name of ['gains', 'ledger', 'summary', 'trajectory']) {
      const region = props[name];
      expect(region.currency).toBe('USD');
      expect(region.forecast).toEqual(props.trajectory.forecast);
    }
    expect(props.assumptions).toEqual({
      currency: 'USD',
      assumptions: props.trajectory.forecast.assumptions,
    });
    expect(props.assumptions.assumptions).toEqual({ monthlyTopup: 0, annualRate: 7 });
  });

  it('passes a generic error, not the cause, when the forecast fails', async () => {
    accountService.findAllWithHistoryForForecast = mock(async () => {
      throw new Error('database is locked');
    }) as any;

    const { status, props } = await renderedProps();

    expect(status).toBe(200);
    expect(props.trajectory).toEqual({
      forecast: null,
      error: 'Failed to load forecast data',
      currency: 'USD',
    });
    expect(JSON.stringify(props)).not.toContain('database is locked');
  });
});
