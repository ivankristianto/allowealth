import { afterAll, beforeAll, describe, expect, setSystemTime, spyOn, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { APIContext } from 'astro';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { parsePartials } from '@/lib/islands/partials';
import type { ReceivedPayment } from '@/lib/contracts/schedule';
import type { RecurringOccurrenceOutput } from '@/lib/types/recurring';
import {
  accountService,
  categoryService,
  recurringOccurrenceService,
  recurringTemplateService,
  scheduleService,
  workspaceMetaService,
} from '@/services';
import { createMockRecurringOccurrence } from '@/services/test-helpers/mocks';
import { compileRecurringOverview } from '../../../helpers/recurring-overview-render';

const WORKSPACE_ID = 'workspace-recurring-timezone';

let buildDir: string;
let renderers: Awaited<ReturnType<typeof compileRecurringOverview>>;

beforeAll(async () => {
  // Keep the temporary output under node_modules for the bare Astro imports it retains.
  buildDir = await mkdtemp(resolve('node_modules/.recurring-test-'));
  renderers = await compileRecurringOverview(buildDir);
});

afterAll(async () => {
  if (buildDir) await rm(buildDir, { recursive: true, force: true });
});

function pendingOccurrence(dueDate: string): RecurringOccurrenceOutput {
  return {
    ...createMockRecurringOccurrence({
      id: `pending-${dueDate}`,
      workspace_id: WORKSPACE_ID,
      due_date: dueDate,
    }),
    templateName: 'Fixture bill',
    templateType: 'expense',
    templateAmount: '10',
    currency: 'USD',
    category: {
      id: 'category-fixture',
      name: 'Bills',
      color: 'blue',
      icon: 'wallet',
      type: 'expense',
    },
    account: { id: 'account-fixture', name: 'Cash', type: 'cash' },
    isInstallment: false,
    installmentLabel: null,
    totalOccurrences: null,
  };
}

function from(html: string, start: string): string {
  const index = html.indexOf(start);
  expect(index).toBeGreaterThan(-1);
  return html.slice(index);
}

function between(html: string, start: string, end: string): string {
  const from = html.indexOf(start);
  const to = html.indexOf(end, from);
  expect(from).toBeGreaterThan(-1);
  expect(to).toBeGreaterThan(from);
  return html.slice(from, to);
}

function pickPartials(partials: Record<string, string>) {
  return {
    queueHtml: partials.pending,
    calendarHtml: partials.calendar,
    statsHtml: partials.stats,
  };
}

function receivedPayment(name: string, month: string, receivedDate: string): ReceivedPayment {
  return {
    account_id: `holding-${name}`,
    name,
    owner_name: 'Fixture owner',
    instrument_group: 'bond',
    currency: 'USD',
    month,
    amount: '25',
    converted: '25',
    received_date: receivedDate,
  };
}

async function renderRecurring({
  instant,
  timeZone,
  dueDates = [],
  received = [],
  view = 'list',
}: {
  instant: string;
  timeZone: string;
  dueDates?: string[];
  received?: ReceivedPayment[];
  view?: 'list' | 'calendar';
}) {
  setSystemTime(new Date(instant));
  try {
    using getTimezone = spyOn(workspaceMetaService, 'getTimezone');
    using findPending = spyOn(recurringOccurrenceService, 'findPending');
    using getCalendarData = spyOn(recurringOccurrenceService, 'getCalendarData');
    using hasTemplates = spyOn(recurringTemplateService, 'hasTemplates');
    using findTemplates = spyOn(recurringTemplateService, 'findAll');
    using findAccounts = spyOn(accountService, 'findAll');
    using findCategories = spyOn(categoryService, 'findAll');
    using monthPayments = spyOn(scheduleService, 'listMonthPayments');
    using paymentChoices = spyOn(scheduleService, 'paymentFormChoices');
    using nextPayments = spyOn(scheduleService, 'listNextHoldingPayments');
    using upcomingPayments = spyOn(scheduleService, 'listUpcomingPayments');

    const occurrences = dueDates.map(pendingOccurrence);
    getTimezone.mockResolvedValue(timeZone);
    findPending.mockImplementation(async (_workspaceId, filters) => {
      const inRange = occurrences.filter(
        (occurrence) =>
          occurrence.due_date.startsWith(filters?.month ?? '') &&
          occurrence.due_date >= (filters?.due_from ?? '') &&
          occurrence.due_date <= (filters?.due_before ?? '9999-12-31')
      );
      return { occurrences: inRange, total: inRange.length };
    });
    getCalendarData.mockResolvedValue([]);
    hasTemplates.mockResolvedValue(true);
    findTemplates.mockResolvedValue({ templates: [], total: 0, page: 1, limit: 10 });
    findAccounts.mockResolvedValue([]);
    findCategories.mockResolvedValue([]);
    monthPayments.mockResolvedValue({
      currency: 'USD',
      current_month: instant.slice(0, 7),
      today: instant.slice(0, 10),
      has_holdings: false,
      payments: [],
      received,
      duplicate_templates: [],
    });
    paymentChoices.mockResolvedValue({ account_groups: [], categories: [] });
    nextPayments.mockResolvedValue({ currency: 'IDR', current_month: '2026-01', payments: [] });
    upcomingPayments.mockResolvedValue({
      currency: 'USD',
      current_month: instant.slice(0, 7),
      today: instant.slice(0, 10),
      has_holdings: false,
      payments: [],
      duplicate_templates: [],
    });

    const locals = {
      user: { id: 'user-fixture', workspaceId: WORKSPACE_ID, role: 'member' },
    } as APIContext['locals'];
    const container = await AstroContainer.create();
    const page = await container.renderToResponse(renderers.RecurringPage, {
      request: new Request(`http://localhost/recurring?view=${view}`),
      locals,
    });
    const url = new URL(
      `http://localhost/api/recurring/overview?_render=html&_partial=month&view=${view}`
    );
    const overview = await renderers.GET({
      url,
      request: new Request(url, { headers: { 'X-Requested-With': 'XMLHttpRequest' } }),
      locals,
    } as APIContext);

    expect(page.status).toBe(200);
    expect(overview.status).toBe(200);
    return {
      pageHtml: await page.text(),
      ...pickPartials(parsePartials(await overview.text())),
      queriedMonths: findPending.mock.calls
        .filter(([, filters]) => filters?.month !== undefined)
        .map(([workspaceId, filters]) => ({ workspaceId, month: filters?.month })),
      rangeStarts: findPending.mock.calls.flatMap(([, filters]) => filters?.due_from ?? []).sort(),
    };
  } finally {
    setSystemTime();
  }
}

describe('Recurring overview workspace dates', () => {
  test.each([
    {
      timeZone: 'Pacific/Kiritimati',
      instant: '2026-10-31T10:15:00Z',
      month: '2026-11',
      monthLabel: 'November 2026',
      nextMonth: '2026-12',
      carryMonth: '2026-10',
    },
    {
      timeZone: 'Pacific/Pago_Pago',
      instant: '2026-11-01T10:45:00Z',
      month: '2026-10',
      monthLabel: 'October 2026',
      nextMonth: '2026-11',
      carryMonth: '2026-09',
    },
  ])('defaults to the workspace month at $instant in $timeZone', async (fixture) => {
    const { month, monthLabel, nextMonth, carryMonth } = fixture;
    const { pageHtml, queueHtml, queriedMonths, rangeStarts } = await renderRecurring(fixture);

    expect(pageHtml).toContain(`data-initial-month="${month}"`);
    expect(queueHtml).toContain(`Pending items in ${monthLabel}`);
    const query = { workspaceId: WORKSPACE_ID, month };
    expect(queriedMonths).toEqual([query, query]);
    expect(rangeStarts).toEqual([`${carryMonth}-01`, `${carryMonth}-01`, `${nextMonth}-01`]);
  });

  test.each([
    {
      timeZone: 'Pacific/Kiritimati',
      instant: '2026-03-15T10:15:00Z',
      dueDates: ['2026-03-15', '2026-03-16', '2026-03-17'],
    },
    {
      timeZone: 'Pacific/Pago_Pago',
      instant: '2026-03-15T10:45:00Z',
      dueDates: ['2026-03-13', '2026-03-14', '2026-03-15'],
    },
  ])('renders the queue cutoff on both SSR paths at $instant in $timeZone', async (fixture) => {
    const { pageHtml, queueHtml } = await renderRecurring(fixture);

    expect(pageHtml).toContain('data-initial-month="2026-03"');
    for (const html of [pageHtml, queueHtml]) {
      expect(html).toContain('1 overdue');
      expect(html).toContain('1 due today');
      expect(html).toContain('1 scheduled');
    }
  });
});

describe('Recurring overview carried occurrences', () => {
  test("lists last month's pending occurrence as overdue on both paths", async () => {
    const { pageHtml, queueHtml } = await renderRecurring({
      timeZone: 'UTC',
      instant: '2026-03-15T10:00:00Z',
      dueDates: ['2026-02-20', '2026-03-20'],
    });

    const pageQueue = from(pageHtml, 'id="recurring-list-view"');
    for (const html of [pageQueue, queueHtml]) {
      expect(html).toContain('1 overdue');
      expect(html).toContain('1 scheduled');
      expect(html).toContain('data-occurrence-id="pending-2026-02-20"');
    }
  });
});

describe('Recurring overview received holding payments', () => {
  test('leaves received payments out of the queue and shows them on the calendar', async () => {
    const fixture = {
      timeZone: 'UTC',
      instant: '2026-03-15T10:00:00Z',
      dueDates: ['2026-03-20'],
      received: [
        receivedPayment('Fixture bond on time', '2026-03', '2026-03-10'),
        receivedPayment('Fixture bond late', '2026-02', '2026-03-04'),
      ],
    };
    const { pageHtml, queueHtml } = await renderRecurring(fixture);
    const calendar = await renderRecurring({ ...fixture, view: 'calendar' });

    const pageQueue = from(pageHtml, 'id="recurring-list-view"');
    const pageCalendar = from(calendar.pageHtml, 'id="recurring-calendar-view"');
    for (const html of [pageQueue, queueHtml]) {
      expect(html).toContain('1 scheduled');
      expect(html).not.toContain('Fixture bond');
      expect(html).not.toMatch(/\d+ received/);
    }
    for (const html of [pageCalendar, calendar.calendarHtml]) {
      expect(html).toContain('Fixture bond on time');
      expect(html).toContain('Fixture bond late');
    }
  });
});

describe('Recurring overview month totals', () => {
  test('renders the month totals with their received and pending split on both paths', async () => {
    const { pageHtml, statsHtml } = await renderRecurring({
      timeZone: 'UTC',
      instant: '2026-03-15T10:00:00Z',
      dueDates: ['2026-03-20'],
      received: [receivedPayment('Fixture bond on time', '2026-03', '2026-03-10')],
    });

    const pageStats = between(
      pageHtml,
      'id="recurring-stats-container"',
      'data-testid="recurring-summary"'
    );
    expect(pageStats).toContain('Recurring · March 2026');
    for (const html of [pageHtml, statsHtml]) {
      const splits = [...html.matchAll(/data-summary-breakdown[^>]*>([\s\S]*?)<\/dd>/g)].map(
        ([, inner]) =>
          inner
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
      );
      expect(splits).toEqual([
        'Received $25 · Pending $0',
        'Paid $0 · Pending $10',
        'So far $25 · Pending -$10',
        'Received $25 Pending $0',
        'Paid $0 Pending $10',
        'So far $25 Pending -$10',
      ]);
    }
  });
});
