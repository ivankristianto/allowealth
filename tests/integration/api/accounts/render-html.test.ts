import { beforeAll, describe, expect, it, mock, spyOn } from 'bun:test';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { parsePartials } from '@/lib/islands/partials';
import { mockModuleForFile } from '@/lib/test-helpers/mock-module';
import * as realView from '@/services/accounts-view.service';

const loadAccountsView = mock(async (input: { query: URLSearchParams }) => ({
  query: input.query.toString(),
  isCurrentMonth: false,
  periodLabel: 'November 2026',
  currentMonthHref: '/accounts',
  isPersonalView: false,
  allAccountsHref: '/accounts',
  clearFiltersHref: '/accounts',
  accountTotalsByCurrency: [],
  debtTotalsByCurrency: [],
  sortedGroups: [],
  currencies: ['IDR'],
  ownerNames: {},
  todayIso: '2026-12-11',
  hasActiveFilters: false,
  defaultCategoryId: 'cat-1',
  reconciliation: [],
  periodStart: new Date(2026, 9, 31),
  periodEnd: new Date(2026, 10, 30),
  closedCount: 2,
  checks: [],
}));
mockModuleForFile('@/services/accounts-view.service', realView, () => ({ loadAccountsView }));

let GET: any;

function htmlContext(query: string) {
  const url = new URL(`http://localhost/api/accounts?_render=html&_partial=all&${query}`);
  return {
    url,
    request: new Request(url, { headers: { 'X-Requested-With': 'XMLHttpRequest' } }),
    locals: { user: { id: 'user-1', workspaceId: 'ws-1', role: 'member' }, perf: undefined },
  } as any;
}

describe('GET /api/accounts?_render=html', () => {
  beforeAll(async () => {
    ({ GET } = await import('@/pages/api/accounts/index'));
  });

  it('renders the page regions from the page query', async () => {
    // bun cannot render .astro files, so each partial renders as the JSON of its props
    const renderToString = spyOn(AstroContainer.prototype, 'renderToString').mockImplementation(
      async (_component: unknown, options?: { props?: unknown }) => JSON.stringify(options?.props)
    );
    try {
      const response = await GET(
        htmlContext(
          'year=2026&month=11&user_id=u2&currency=IDR&account_currency=USD&account_currency=EUR'
        )
      );
      expect(response.status).toBe(200);
      const parts = parsePartials(await response.text());
      expect(Object.keys(parts).sort()).toEqual([
        'actions',
        'checks',
        'list',
        'notice',
        'reconciliation',
        'summary',
      ]);
      expect(JSON.parse(parts.list).readOnly).toBe(true);
      expect(JSON.parse(parts.actions)).toEqual({
        defaultCategoryId: 'cat-1',
        closedCount: 2,
        readOnly: true,
      });
      // The island's own currency never reaches the filter; the page's travels as account_currency
      const query = new URLSearchParams(
        (loadAccountsView.mock.calls[0][0] as { query: URLSearchParams }).query
      );
      expect(query.getAll('currency')).toEqual(['USD', 'EUR']);
      expect(query.has('account_currency')).toBe(false);
      expect(query.get('user_id')).toBe('u2');
    } finally {
      renderToString.mockRestore();
    }
  });

  it('refuses the page regions to an app password', async () => {
    const context = htmlContext('year=2026&month=11');
    context.locals.appPassword = { tokenId: 't1', permissions: ['accounts:read'] };
    const response = await GET(context);
    expect(response.status).toBe(403);
  });

  it('refuses an HTML render without the XHR header', async () => {
    const url = new URL('http://localhost/api/accounts?_render=html');
    const response = await GET({
      url,
      request: new Request(url),
      locals: { user: { id: 'user-1', workspaceId: 'ws-1', role: 'member' } },
    } as any);
    expect(response.status).toBe(403);
  });
});
