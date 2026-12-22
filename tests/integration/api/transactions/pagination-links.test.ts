import { afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { transactionService, workspaceMetaService } from '@/services';

const originals = {
  findAll: transactionService.findAll,
  count: transactionService.count,
  getWorkspaceCurrencies: workspaceMetaService.getWorkspaceCurrencies,
  getTimezone: workspaceMetaService.getTimezone,
};

beforeEach(() => {
  transactionService.findAll = mock(async () => []) as any;
  transactionService.count = mock(async () => 160) as any;
  workspaceMetaService.getWorkspaceCurrencies = mock(async () => ({
    primary: 'USD',
    secondary: null,
  })) as any;
  workspaceMetaService.getTimezone = mock(async () => 'UTC') as any;
});

afterEach(() => {
  transactionService.findAll = originals.findAll;
  transactionService.count = originals.count;
  workspaceMetaService.getWorkspaceCurrencies = originals.getWorkspaceCurrencies;
  workspaceMetaService.getTimezone = originals.getTimezone;
});

test('a reload renders its page links from the /transactions address on screen', async () => {
  const { GET } = await import('@/pages/api/transactions/index');
  const renderToString = spyOn(AstroContainer.prototype, 'renderToString').mockResolvedValue('');
  try {
    const url = new URL(
      'http://localhost/api/transactions?_render=html&_partial=pagination&type=income' +
        '&search=a%26b&category_ids=c1,c2&start_date=2026-11-01&end_date=2026-11-30&limit=25&offset=50'
    );
    await GET({
      url,
      request: new Request(url, { headers: { 'X-Requested-With': 'XMLHttpRequest' } }),
      locals: { user: { id: 'user-1', workspaceId: 'ws-1', role: 'member' }, perf: undefined },
    } as any);

    const options = renderToString.mock.calls[0]![1]!;
    expect(options.props).toMatchObject({ page: 3, totalPages: 7 });
    const page = new URL(options.request!.url);
    expect(page.pathname).toBe('/transactions');
    expect(Object.fromEntries(page.searchParams)).toEqual({
      type: 'income',
      search: 'a&b',
      category_ids: 'c1,c2',
      month: '11-2026',
      page: '3',
    });
  } finally {
    renderToString.mockRestore();
  }
});
