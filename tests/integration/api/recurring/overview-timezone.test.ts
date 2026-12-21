import { afterAll, beforeAll, describe, expect, setSystemTime, spyOn, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { APIContext } from 'astro';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { parsePartials } from '@/lib/islands/partials';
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

async function renderRecurring({
  instant,
  timeZone,
  dueDates = [],
}: {
  instant: string;
  timeZone: string;
  dueDates?: string[];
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

    const occurrences = dueDates.map(pendingOccurrence);
    getTimezone.mockResolvedValue(timeZone);
    findPending.mockResolvedValue({ occurrences, total: occurrences.length });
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
      duplicate_templates: [],
    });
    paymentChoices.mockResolvedValue({ account_groups: [], categories: [] });
    nextPayments.mockResolvedValue({ currency: 'IDR', current_month: '2026-01', payments: [] });

    const locals = {
      user: { id: 'user-fixture', workspaceId: WORKSPACE_ID, role: 'member' },
    } as APIContext['locals'];
    const container = await AstroContainer.create();
    const page = await container.renderToResponse(renderers.RecurringPage, {
      request: new Request('http://localhost/recurring'),
      locals,
    });
    const url = new URL('http://localhost/api/recurring/overview?_render=html&_partial=month');
    const overview = await renderers.GET({
      url,
      request: new Request(url, { headers: { 'X-Requested-With': 'XMLHttpRequest' } }),
      locals,
    } as APIContext);

    expect(page.status).toBe(200);
    expect(overview.status).toBe(200);
    return {
      pageHtml: await page.text(),
      queueHtml: parsePartials(await overview.text()).pending,
      queriedMonths: findPending.mock.calls.map(([workspaceId, filters]) => ({
        workspaceId,
        month: filters?.month,
      })),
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
    },
    {
      timeZone: 'Pacific/Pago_Pago',
      instant: '2026-11-01T10:45:00Z',
      month: '2026-10',
      monthLabel: 'October 2026',
    },
  ])('defaults to the workspace month at $instant in $timeZone', async (fixture) => {
    const { month, monthLabel } = fixture;
    const { pageHtml, queueHtml, queriedMonths } = await renderRecurring(fixture);

    expect(pageHtml).toContain(`data-initial-month="${month}"`);
    expect(queueHtml).toContain(`Recurring items in ${monthLabel}`);
    const query = { workspaceId: WORKSPACE_ID, month };
    expect(queriedMonths).toEqual([query, query]);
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
