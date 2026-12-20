import { beforeAll, beforeEach, describe, expect, it, mock } from 'bun:test';
import { mockModuleForFile } from '@/lib/test-helpers/mock-module';
import * as realServices from '@/services';
import { parseRecurringOverviewParams } from './overview-params';

const TOTAL = 14;
const findAll = mock((_workspaceId: string, filters: { page: number; limit: number }) => {
  const start = (filters.page - 1) * filters.limit;
  const count = Math.max(0, Math.min(filters.limit, TOTAL - start));
  return Promise.resolve({
    templates: Array.from({ length: count }, (_, i) => ({ id: `t${start + i}` })),
    total: TOTAL,
    page: filters.page,
    limit: filters.limit,
  });
});

const HOLDINGS = [
  'Alpha Bond',
  'Beta Note',
  'Gamma Deposit',
  'Delta Bond',
  'Epsilon Note',
  'Zeta Bond',
  'Eta Bond',
  'Theta Bond',
];
const listNextHoldingPayments = mock(() =>
  Promise.resolve({
    currency: 'IDR',
    current_month: '2026-12',
    payments: HOLDINGS.map((name, i) => ({
      account_id: `h${i}`,
      name,
      owner_name: i % 2 === 0 ? 'Member A' : 'Member B',
    })),
  })
);

mockModuleForFile('@/services', realServices, () => ({
  recurringTemplateService: { findAll, hasTemplates: () => Promise.resolve(true) },
  scheduleService: { listNextHoldingPayments },
}));

let loadRecurringOverview: typeof import('./overview').loadRecurringOverview;

const load = (query: string) =>
  loadRecurringOverview(
    'ws-1',
    parseRecurringOverviewParams(new URLSearchParams(query), '2026-12'),
    ['templates']
  );

describe('loadRecurringOverview templates', () => {
  beforeAll(async () => {
    ({ loadRecurringOverview } = await import('./overview'));
  });

  beforeEach(() => {
    findAll.mockClear();
    listNextHoldingPayments.mockClear();
  });

  const holdingIds = (data: Awaited<ReturnType<typeof load>>) =>
    data.templates?.holdings.map((holding) => holding.account_id);

  // 14 templates and 8 holdings: page 2 ends the templates and starts the holdings
  it('loads the requested page, holdings after the templates', async () => {
    const data = await load('page=2');
    expect(data.templates?.page).toBe(2);
    expect(data.templates?.templates).toHaveLength(4);
    expect(holdingIds(data)).toEqual(['h0', 'h1', 'h2', 'h3', 'h4', 'h5']);
    expect(data.templates?.total).toBe(22);
    expect(data.templates?.showOwner).toBe(true);
    expect(findAll).toHaveBeenCalledTimes(1);
  });

  it('a page of holdings alone continues where the last one stopped', async () => {
    const data = await load('page=3');
    expect(data.templates?.templates).toHaveLength(0);
    expect(holdingIds(data)).toEqual(['h6', 'h7']);
  });

  it('search and the Income tab include the holdings; Expenses leaves them out', async () => {
    expect(holdingIds(await load('type=income&search=bond&page=2'))).toEqual([
      'h0',
      'h3',
      'h5',
      'h6',
      'h7',
    ]);
    const expenses = await load('type=expense&page=2');
    expect(holdingIds(expenses)).toEqual([]);
    expect(expenses.templates?.total).toBe(TOTAL);
    expect(listNextHoldingPayments).toHaveBeenCalledTimes(1);
  });

  // ?page=99 from an old URL, or the last template on the last page cancelled
  it('shows the last page for a page past the end', async () => {
    const data = await load('page=99');
    expect(data.templates?.page).toBe(3);
    expect(holdingIds(data)).toEqual(['h6', 'h7']);
    expect(findAll).toHaveBeenCalledTimes(2);
  });

  it('loads nothing else when only the templates are asked for', async () => {
    const data = await load('');
    expect(data.summary).toBeUndefined();
    expect(data.pending).toBeUndefined();
    expect(data.calendar).toBeUndefined();
  });
});
