import { beforeAll, beforeEach, describe, expect, it, mock } from 'bun:test';
import type { RecurringTemplate } from '@/lib/types/recurring';
import { mockModuleForFile } from '@/lib/test-helpers/mock-module';
import * as realServices from '@/services';
import { parseRecurringOverviewParams } from './overview-params';

const TOTAL = 14;
const requestedTypes: Array<string | undefined> = [];
interface FindAllFilters {
  offset?: number;
  limit: number;
  type?: string;
  status?: string;
  hideCancelled?: boolean;
}
let listCalls = 0;
const OPEN_IDS = Array.from({ length: TOTAL }, (_, i) => `t${i}`);
const findAll = mock((_workspaceId: string, filters: FindAllFilters) => {
  const ids =
    filters.status === 'cancelled'
      ? ['c0']
      : filters.hideCancelled
        ? OPEN_IDS
        : [...OPEN_IDS, 'c0'];
  if (filters.status !== 'cancelled') {
    listCalls += 1;
    requestedTypes.push(filters.type);
  }
  const start = filters.offset ?? 0;
  return Promise.resolve({
    templates: ids
      .slice(start, start + filters.limit)
      .map((id) => ({ id, status: 'active', nextDueDate: '2031-01-09' })),
    total: ids.length,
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

// Last month's unpaid coupon rides along with this month's two payments
const payment = (account_id: string, month: string, amount: string, state: string) => ({
  account_id,
  name: `Holding ${account_id}`,
  currency: 'IDR',
  month,
  state,
  recordable: true,
  amount,
  estimated_date: `${month}-15`,
});
const listMonthPayments = mock((_workspaceId: string, month: string) =>
  Promise.resolve({
    currency: 'IDR',
    current_month: '2026-12',
    today: '2026-12-19',
    has_holdings: true,
    payments: [
      payment('p0', '2026-11', '400000', 'overdue'),
      payment('p1', month, '500000', 'due'),
      payment('p2', month, '250000.50', 'due'),
    ],
    duplicate_templates: [],
    received: [
      { account_id: 'r0', currency: 'IDR', month: '2026-11', amount: '90000' },
      { account_id: 'r1', currency: 'IDR', month, amount: '200000' },
    ],
  })
);
const carriedOccurrences: Array<{ id: string; status: string; due_date: string }> = [];
const findPending = mock((_workspaceId: string, filters: { due_from?: string }) =>
  Promise.resolve(
    filters.due_from === '2026-11-01'
      ? { occurrences: carriedOccurrences, total: carriedOccurrences.length }
      : monthOccurrences()
  )
);
const monthOccurrences = () => ({
  occurrences: [
    {
      id: 'o1',
      status: 'pending',
      templateType: 'income',
      templateAmount: '1000000',
      currency: 'IDR',
    },
    {
      id: 'o2',
      status: 'pending',
      templateType: 'expense',
      templateAmount: '300000',
      currency: 'IDR',
    },
    {
      id: 'o3',
      status: 'confirmed',
      templateType: 'expense',
      templateAmount: '100000',
      confirmed_amount: '120000',
      currency: 'IDR',
    },
    {
      id: 'o4',
      status: 'skipped',
      templateType: 'expense',
      templateAmount: '50000',
      currency: 'IDR',
    },
  ],
  total: 4,
});

mockModuleForFile('@/services', realServices, () => ({
  recurringTemplateService: {
    findAll,
    hasTemplates: () => Promise.resolve(true),
    getPaymentPlans: (_workspaceId: string, templates: RecurringTemplate[]) =>
      Promise.resolve(
        new Map(
          templates.map((schedule) => [
            schedule.id,
            {
              schedule,
              history: {
                doneOrSkippedNumbers: [],
                lastDoneOrSkippedDate: null,
                openWithOverdue: [],
              },
              today: '2026-12-19',
              missedWhilePaused: 0,
            },
          ])
        )
      ),
  },
  recurringOccurrenceService: { findPending, getCalendarData: () => Promise.resolve([]) },
  scheduleService: { listNextHoldingPayments, listMonthPayments },
  workspaceMetaService: { getWorkspaceToday: () => Promise.resolve('2026-12-19') },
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
    listCalls = 0;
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
    expect(listCalls).toBe(1);
  });

  it('asks for income templates on a plain load and on an old type=all link', async () => {
    for (const query of ['', 'type=all']) {
      requestedTypes.length = 0;
      await load(query);
      expect(requestedTypes).toEqual(['income']);
    }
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
    expect(listCalls).toBe(2);
  });

  it('leaves cancelled templates out by default and lists them when the filter shows them', async () => {
    const hidden = await load('page=3');
    expect(templateIds(hidden)).toEqual(['t12', 't13']);
    expect(hidden.templates?.total).toBe(22);
    expect(hidden.templates?.cancelledCount).toBe(1);
    expect(hidden.templates?.showCancelled).toBe(false);

    const shown = await load('page=3&cancelled=show');
    expect(templateIds(shown)).toEqual(['t12', 't13', 'c0']);
    expect(shown.templates?.total).toBe(23);
    expect(shown.templates?.cancelledCount).toBe(1);
    expect(shown.templates?.showCancelled).toBe(true);
  });

  it('loads nothing else when only the templates are asked for', async () => {
    const data = await load('');
    expect(data.summary).toBeUndefined();
    expect(data.pending).toBeUndefined();
    expect(data.calendar).toBeUndefined();
  });
});

describe('loadRecurringOverview month', () => {
  beforeAll(async () => {
    ({ loadRecurringOverview } = await import('./overview'));
  });

  const loadMonth = (month: string) =>
    loadRecurringOverview(
      'ws-1',
      parseRecurringOverviewParams(new URLSearchParams(`month=${month}`), '2026-12'),
      ['stats', 'pending', 'calendar']
    );

  it("puts the viewed month's scheduled payments in the queue, calendar and totals", async () => {
    const data = await loadMonth('2026-12');
    expect(listMonthPayments).toHaveBeenLastCalledWith('ws-1', '2026-12');
    expect(data.pending?.scheduled.payments.map((row) => row.account_id)).toEqual([
      'p0',
      'p1',
      'p2',
    ]);
    // Last month's payment is due in November, so it stays out of December's calendar and totals
    expect(data.calendar?.scheduled.payments.map((row) => row.account_id)).toEqual(['p1', 'p2']);
    expect(data.summary?.income).toEqual([
      { currency: 'IDR', total: '1950000.5', settled: '200000', pending: '1750000.5' },
    ]);
    expect(data.summary?.expenses).toEqual([
      { currency: 'IDR', total: '420000', settled: '120000', pending: '300000' },
    ]);
    expect(data.summary?.net).toEqual([
      { currency: 'IDR', total: '1530000.5', settled: '80000', pending: '1450000.5' },
    ]);
    expect(data.summary?.scheduledIncomeCount).toBe(3);
    expect(data.pending?.occurrences.map((row) => row.id)).toEqual(['o1', 'o2']);
  });

  it("carries last month's unpaid occurrences into this month's queue, not its totals", async () => {
    carriedOccurrences.push({ id: 'o0', status: 'pending', due_date: '2026-11-03' });
    try {
      const december = await loadMonth('2026-12');
      expect(december.pending?.occurrences.map((row) => row.id)).toEqual(['o0', 'o1', 'o2']);
      expect(december.summary?.expenses).toEqual([
        { currency: 'IDR', total: '420000', settled: '120000', pending: '300000' },
      ]);
      const january = await loadMonth('2027-01');
      expect(january.pending?.occurrences.map((row) => row.id)).toEqual(['o1', 'o2']);
    } finally {
      carriedOccurrences.length = 0;
    }
  });

  it('asks for the month the period navigator moved to', async () => {
    const data = await loadMonth('2027-01');
    expect(listMonthPayments).toHaveBeenLastCalledWith('ws-1', '2027-01');
    expect(data.calendar?.scheduled.payments.map((row) => row.month)).toEqual([
      '2027-01',
      '2027-01',
    ]);
  });
});
