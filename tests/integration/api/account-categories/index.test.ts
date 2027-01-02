import { afterEach, beforeAll, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { accountCategoryService, accountService } from '@/services';
import { parsePartials } from '@/lib/islands/partials';

let GET: any;

const originalFindAll = accountCategoryService.findAll;
const originalCountByCategory = accountService.countByCategory;

const category = (
  id: string,
  name: string,
  isLiability: boolean,
  description: string | null = null
) => ({ id, name, description, is_liability: isLiability, is_system: false, sort_order: 0 });

function htmlContext(query: string) {
  const url = new URL(`http://localhost/api/account-categories?_render=html&${query}`);
  return {
    url,
    request: new Request(url, { headers: { 'X-Requested-With': 'XMLHttpRequest' } }),
    locals: { user: { id: 'user-1', workspaceId: 'ws-1', role: 'member' }, perf: undefined },
  } as any;
}

// bun cannot render .astro files, so each partial renders as the JSON of its props
async function renderedProps(query: string) {
  const renderToString = spyOn(AstroContainer.prototype, 'renderToString').mockImplementation(
    async (_component: unknown, options?: { props?: unknown }) => JSON.stringify(options?.props)
  );
  try {
    const response = await GET(htmlContext(query));
    const body = await response.text();
    if (response.status !== 200) return { status: response.status, props: {} };
    const parts = parsePartials(body);
    const props = Object.fromEntries(
      Object.entries(parts).map(([name, html]) => [name, JSON.parse(html)])
    );
    return { status: response.status, props };
  } finally {
    renderToString.mockRestore();
  }
}

describe('GET /api/account-categories?_render=html', () => {
  beforeAll(async () => {
    ({ GET } = await import('@/pages/api/account-categories/index'));
  });

  beforeEach(() => {
    accountCategoryService.findAll = mock(async () => [
      category('c1', 'Savings', false, 'Emergency fund'),
      category('c2', 'Brokerage', false),
      category('c3', 'Car loan', true, 'Savings plan payoff'),
    ]) as any;
    accountService.countByCategory = mock(async () => [{ category_id: 'c1', count: 2 }]) as any;
  });

  afterEach(() => {
    accountCategoryService.findAll = originalFindAll;
    accountService.countByCategory = originalCountByCategory;
  });

  it('renders the workspace count and the searched rows for the visible tab', async () => {
    const { status, props } = await renderedProps('_partial=all&search=savings&type=liability');

    expect(status).toBe(200);
    expect(Object.keys(props).sort()).toEqual(['count', 'table']);
    // The count is the whole workspace; search narrows only the table
    expect(props.count).toEqual({ total: 3 });
    expect(props.table.typeFilter).toBe('liability');
    expect(props.table.categories.map((row: { id: string }) => row.id)).toEqual(['c1', 'c3']);
    expect(props.table.categories[0].accountCount).toBe(2);
    expect(props.table.categories[1].accountCount).toBe(0);
  });

  it('renders only the table for _partial=table and rejects an unknown partial', async () => {
    const tableOnly = await renderedProps('_partial=table');
    expect(Object.keys(tableOnly.props)).toEqual(['table']);
    expect(tableOnly.props.table.typeFilter).toBe('account');

    const invalid = await renderedProps('_partial=summary');
    expect(invalid.status).toBe(400);
  });
});
