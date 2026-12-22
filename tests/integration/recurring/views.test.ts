import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { APIContext } from 'astro';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { Window } from 'happy-dom';
import type { DuplicateIncomeTemplate } from '@/lib/contracts/schedule';
import {
  accountService,
  categoryService,
  creditCardBillService,
  recurringForecastService,
  recurringOccurrenceService,
  recurringTemplateService,
  scheduleService,
  workspaceMetaService,
} from '@/services';
import { compileRecurringOverview } from '../../helpers/recurring-overview-render';

const VIEWS = [
  { label: 'Queue', url: '/recurring', region: 'pending' },
  { label: 'Calendar', url: '/recurring?view=calendar', region: 'calendar' },
  { label: 'Templates', url: '/recurring?view=templates', region: 'templates' },
  { label: 'Coverage', url: '/recurring/forecast', region: null },
] as const;
const DUPLICATES: DuplicateIncomeTemplate[] = ['Fixture coupon', 'Fixture interest'].map(
  (name, index) => ({
    template_id: `template-${index}`,
    name,
    account_name: 'Fixture account',
    holding_names: ['Fixture bond'],
  })
);

let buildDir: string;
let renderers: Awaited<ReturnType<typeof compileRecurringOverview>>;

beforeAll(async () => {
  buildDir = await mkdtemp(resolve('node_modules/.recurring-test-'));
  renderers = await compileRecurringOverview(buildDir);
});

afterAll(async () => {
  if (buildDir) await rm(buildDir, { recursive: true, force: true });
});

async function renderView(path: string, duplicates: DuplicateIncomeTemplate[] = []) {
  using today = spyOn(workspaceMetaService, 'getWorkspaceToday');
  using currencies = spyOn(workspaceMetaService, 'getWorkspaceCurrencies');
  using findPending = spyOn(recurringOccurrenceService, 'findPending');
  using calendarData = spyOn(recurringOccurrenceService, 'getCalendarData');
  using hasTemplates = spyOn(recurringTemplateService, 'hasTemplates');
  using findTemplates = spyOn(recurringTemplateService, 'findAll');
  using forecast = spyOn(recurringForecastService, 'getForecast');
  using accounts = spyOn(accountService, 'findAll');
  using categories = spyOn(categoryService, 'findAll');
  using statements = spyOn(creditCardBillService, 'listStatements');
  using monthPayments = spyOn(scheduleService, 'listMonthPayments');
  using upcomingPayments = spyOn(scheduleService, 'listUpcomingPayments');
  using nextPayments = spyOn(scheduleService, 'listNextHoldingPayments');
  using monthRange = spyOn(scheduleService, 'getMonthRange');
  using choices = spyOn(scheduleService, 'paymentFormChoices');

  const payments = {
    currency: 'USD' as const,
    current_month: '2026-03',
    today: '2026-03-15',
    has_holdings: true,
    payments: [],
    duplicate_templates: duplicates,
  };
  today.mockResolvedValue('2026-03-15');
  currencies.mockResolvedValue({ primary: 'USD', secondary: null });
  findPending.mockResolvedValue({ occurrences: [], total: 0 });
  calendarData.mockResolvedValue([]);
  hasTemplates.mockResolvedValue(true);
  findTemplates.mockResolvedValue({ templates: [], total: 0, page: 1, limit: 10 });
  forecast.mockResolvedValue({ rows: [], totals: [], monthKeys: [] });
  accounts.mockResolvedValue([]);
  categories.mockResolvedValue([]);
  statements.mockResolvedValue({ todayIso: '2026-03-15', cards: [] });
  monthPayments.mockResolvedValue({ ...payments, received: [] });
  upcomingPayments.mockResolvedValue(payments);
  nextPayments.mockResolvedValue({ currency: 'USD', current_month: '2026-03', payments: [] });
  monthRange.mockRejectedValue(new Error('No schedule fixture'));
  choices.mockResolvedValue({ account_groups: [], categories: [] });

  const container = await AstroContainer.create();
  const response = await container.renderToResponse(
    path.startsWith('/recurring/forecast') ? renderers.CoveragePage : renderers.RecurringPage,
    {
      request: new Request(`http://localhost${path}`),
      locals: {
        user: { id: 'user-fixture', workspaceId: 'workspace-views', role: 'member' },
      } as APIContext['locals'],
    }
  );
  expect(response.status).toBe(200);
  const { document } = new Window();
  document.body.innerHTML = await response.text();
  return document;
}

describe('Recurring views', () => {
  test.each([...VIEWS])('$label shows the same navigation and New Recurring', async (view) => {
    const page = await renderView(view.url);
    const nav = page.querySelector('nav[aria-label="Recurring views"]')!;

    expect([...nav.querySelectorAll('a')].map((link) => link.textContent.trim())).toEqual(
      VIEWS.map(({ label }) => label)
    );
    const current = [...nav.querySelectorAll('[aria-current="page"]')];
    expect(current.map((link) => link.textContent.trim())).toEqual([view.label]);
    expect(page.querySelectorAll('button[data-open-recurring-template]')).toHaveLength(1);
    expect(page.querySelector('#recurring-template-form')).not.toBeNull();
    expect(page.body.textContent).not.toMatch(/\bSchedules\b/);
  });

  test.each([...VIEWS])('$label carries the chosen month to every view', async (view) => {
    const separator = view.url.includes('?') ? '&' : '?';
    const page = await renderView(`${view.url}${separator}month=2025-11`);
    const months = [...page.querySelectorAll('a[data-recurring-view]')].map((link) =>
      new URL(link.getAttribute('href')!, 'http://localhost').searchParams.get('month')
    );
    expect(months).toEqual(['2025-11', '2025-11', '2025-11', '2025-11']);
  });

  test('Coverage keeps the month through its own filters', async () => {
    const page = await renderView('/recurring/forecast?month=2025-11');
    expect(page.querySelector('#forecast-filters input[name="month"]')?.getAttribute('value')).toBe(
      '2025-11'
    );
    const range = page.querySelector('[aria-label="Projection range"] a')!;
    expect(range.getAttribute('href')).toContain('month=2025-11');
  });

  test('paints only the regions of the open view', async () => {
    for (const view of VIEWS) {
      const page = await renderView(view.url);
      const regions = [...page.querySelectorAll('[data-island-region]')].map((region) =>
        region.getAttribute('data-island-region')
      );
      const main = regions.filter((name) =>
        ['pending', 'calendar', 'templates'].includes(name ?? '')
      );
      expect(main).toEqual(view.region ? [view.region] : []);
    }
  });
});

describe('Double-entry warning', () => {
  test('is one closed line that counts the incomes and holds their actions', async () => {
    const page = await renderView('/recurring', DUPLICATES);
    const warning = page.querySelector('details[data-duplicate-incomes]')!;

    expect(warning.hasAttribute('open')).toBe(false);
    expect(warning.querySelector('summary')?.textContent.trim()).toBe(
      '2 incomes may be entered twice'
    );
    expect(
      [...warning.querySelectorAll('button[data-complete-template]')].map((button) =>
        button.getAttribute('aria-label')
      )
    ).toEqual(['Mark Fixture coupon completed', 'Mark Fixture interest completed']);
  });

  test('uses the singular for one income and disappears without any', async () => {
    const one = await renderView('/recurring?view=calendar', DUPLICATES.slice(0, 1));
    expect(one.querySelector('[data-duplicate-incomes] summary')?.textContent.trim()).toBe(
      '1 income may be entered twice'
    );
    const none = await renderView('/recurring');
    expect(none.querySelector('[data-duplicate-incomes]')).toBeNull();
  });
});
