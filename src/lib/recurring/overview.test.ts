import { beforeAll, beforeEach, describe, expect, it, mock } from 'bun:test';
import { mockModuleForFile } from '@/lib/test-helpers/mock-module';
import * as realServices from '@/services';
import { parseRecurringOverviewParams } from './overview-params';

const TOTAL = 14;
const findAll = mock((_workspaceId: string, filters: { offset: number; limit: number }) => {
  const start = filters.offset;
  const count = Math.max(0, Math.min(filters.limit, TOTAL - start));
  return Promise.resolve({
    templates: Array.from({ length: count }, (_, i) => ({ id: `t${start + i}` })),
    total: TOTAL,
    page: 1,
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
const defaultHoldings = () =>
  Promise.resolve({
    currency: 'IDR',
    current_month: '2026-12',
    payments: HOLDINGS.map((name, i) => ({
      account_id: `h${i}`,
      name,
      owner_name: i % 2 === 0 ? 'Member A' : 'Member B',
    })),
  });
const listNextHoldingPayments = mock(defaultHoldings);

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

  const templateIds = (data: Awaited<ReturnType<typeof load>>) =>
    data.templates?.templates.map((template) => template.id);

  // 8 holdings and 14 templates, 10 a page: the holdings lead, the templates follow
  it('puts the holdings first, then fills the page with templates', async () => {
    const data = await load('');
    expect(holdingIds(data)).toEqual(['h0', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7']);
    expect(templateIds(data)).toEqual(['t0', 't1']);
    expect(data.templates?.total).toBe(22);
    expect(data.templates?.showOwner).toBe(true);
    expect(findAll).toHaveBeenCalledTimes(1);
  });

  it('later pages continue the templates where the first page stopped', async () => {
    const second = await load('page=2');
    expect(holdingIds(second)).toEqual([]);
    expect(templateIds(second)).toEqual([
      't2',
      't3',
      't4',
      't5',
      't6',
      't7',
      't8',
      't9',
      't10',
      't11',
    ]);
    expect(templateIds(await load('page=3'))).toEqual(['t12', 't13']);
  });

  it('search and the Income tab include the holdings; Expenses leaves them out', async () => {
    const income = await load('type=income&search=bond');
    expect(holdingIds(income)).toEqual(['h0', 'h3', 'h5', 'h6', 'h7']);
    expect(templateIds(income)).toEqual(['t0', 't1', 't2', 't3', 't4']);
    const expenses = await load('type=expense&page=2');
    expect(holdingIds(expenses)).toEqual([]);
    expect(templateIds(expenses)).toEqual(['t10', 't11', 't12', 't13']);
    expect(expenses.templates?.total).toBe(TOTAL);
    expect(listNextHoldingPayments).toHaveBeenCalledTimes(1);
  });

  it('a page full of holdings still counts the templates, and the next page mixes both', async () => {
    const many = Array.from({ length: 12 }, (_, i) => ({
      account_id: `m${i}`,
      name: `Sample Holding ${i}`,
      owner_name: 'Member A',
    }));
    listNextHoldingPayments.mockImplementation(() =>
      Promise.resolve({ currency: 'IDR', current_month: '2026-12', payments: many })
    );
    try {
      const first = await load('');
      expect(holdingIds(first)).toHaveLength(10);
      expect(templateIds(first)).toEqual([]);
      expect(first.templates?.total).toBe(26);
      const second = await load('page=2');
      expect(holdingIds(second)).toEqual(['m10', 'm11']);
      expect(templateIds(second)).toEqual(['t0', 't1', 't2', 't3', 't4', 't5', 't6', 't7']);
    } finally {
      listNextHoldingPayments.mockImplementation(defaultHoldings);
    }
  });

  // ?page=99 from an old URL, or the last template on the last page cancelled
  it('shows the last page for a page past the end', async () => {
    const data = await load('page=99');
    expect(data.templates?.page).toBe(3);
    expect(templateIds(data)).toEqual(['t12', 't13']);
    expect(findAll).toHaveBeenCalledTimes(2);
  });

  it('loads nothing else when only the templates are asked for', async () => {
    const data = await load('');
    expect(data.summary).toBeUndefined();
    expect(data.pending).toBeUndefined();
    expect(data.calendar).toBeUndefined();
  });
});
