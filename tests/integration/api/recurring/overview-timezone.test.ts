import { afterAll, beforeAll, describe, expect, setSystemTime, spyOn, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import type { APIContext } from 'astro';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { parsePartials } from '@/lib/islands/partials';
import type { RecurringOccurrenceOutput } from '@/lib/types/recurring';
import {
  accountService,
  categoryService,
  recurringOccurrenceService,
  recurringTemplateService,
  workspaceMetaService,
} from '@/services';
import { createMockRecurringOccurrence } from '@/services/test-helpers/mocks';

const PAGE = 'src/pages/recurring/index';
const OVERVIEW = 'src/pages/api/recurring/overview';
const WORKSPACE_ID = 'workspace-recurring-timezone';

let buildDir: string;
let RecurringPage: typeof import('@/pages/recurring/index.astro').default;
let GET: typeof import('@/pages/api/recurring/overview').GET;

beforeAll(async () => {
  // Use the compiler installed with Astro while keeping the test bundle's package resolution local.
  const requireFromAstro = createRequire(import.meta.resolve('astro'));
  const { transform } = requireFromAstro(
    '@astrojs/compiler-rs'
  ) as typeof import('@astrojs/compiler-rs');
  buildDir = await mkdtemp(resolve('node_modules/.recurring-test-'));
  await Bun.build({
    entrypoints: [`${PAGE}.astro`, `${OVERVIEW}.ts`],
    root: process.cwd(),
    outdir: buildDir,
    target: 'bun',
    external: ['astro', 'astro/*'],
    plugins: [
      {
        name: 'recurring-test-astro',
        setup(build) {
          build.onResolve({ filter: /^@\/services$/ }, () => ({
            path: resolve('src/services/index.ts'),
            external: true,
          }));
          build.onLoad({ filter: /\.astro$/ }, async ({ path }) => {
            // Skip the global authenticated shell and render the real recurring page in its slot.
            const source = path.endsWith('/ProtectedLayout.astro')
              ? '<slot />'
              : await Bun.file(path).text();
            const compiled = transform(source, {
              filename: path,
              internalURL: 'astro/compiler-runtime',
              resultScopedSlot: true,
              resolvePath: (specifier) => specifier,
            });
            const error = compiled.diagnostics.find(({ severity }) => severity === 'error');
            if (error) throw new Error(`${path}: ${error.text}`);
            return { contents: compiled.code, loader: 'ts' };
          });
        },
      },
    ],
  });
  ({ default: RecurringPage } = await import(join(buildDir, `${PAGE}.js`)));
  ({ GET } = await import(join(buildDir, `${OVERVIEW}.js`)));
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

async function renderRecurring(instant: string, timeZone: string, dueDates: string[] = []) {
  setSystemTime(new Date(instant));
  try {
    using getTimezone = spyOn(workspaceMetaService, 'getTimezone');
    using findPending = spyOn(recurringOccurrenceService, 'findPending');
    using getCalendarData = spyOn(recurringOccurrenceService, 'getCalendarData');
    using hasTemplates = spyOn(recurringTemplateService, 'hasTemplates');
    using findTemplates = spyOn(recurringTemplateService, 'findAll');
    using findAccounts = spyOn(accountService, 'findAll');
    using findCategories = spyOn(categoryService, 'findAll');

    const occurrences = dueDates.map(pendingOccurrence);
    getTimezone.mockResolvedValue(timeZone);
    findPending.mockResolvedValue({ occurrences, total: occurrences.length });
    getCalendarData.mockResolvedValue([]);
    hasTemplates.mockResolvedValue(true);
    findTemplates.mockResolvedValue({ templates: [], total: 0, page: 1, limit: 10 });
    findAccounts.mockResolvedValue([]);
    findCategories.mockResolvedValue([]);

    const locals = {
      user: { id: 'user-fixture', workspaceId: WORKSPACE_ID, role: 'member' },
    } as APIContext['locals'];
    const container = await AstroContainer.create();
    const page = await container.renderToResponse(RecurringPage, {
      request: new Request('http://localhost/recurring'),
      locals,
    });
    const url = new URL('http://localhost/api/recurring/overview?_render=html&_partial=month');
    const overview = await GET({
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
  ])(
    'defaults to the workspace month at $instant in $timeZone',
    async ({ instant, timeZone, month, monthLabel }) => {
      const { pageHtml, queueHtml, queriedMonths } = await renderRecurring(instant, timeZone);

      expect(pageHtml).toContain(`data-initial-month="${month}"`);
      expect(queueHtml).toContain(`Pending items in ${monthLabel}`);
      const query = { workspaceId: WORKSPACE_ID, month };
      expect(queriedMonths).toEqual([query, query]);
    }
  );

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
  ])(
    'renders the queue cutoff on both SSR paths at $instant in $timeZone',
    async ({ instant, timeZone, dueDates }) => {
      const { pageHtml, queueHtml } = await renderRecurring(instant, timeZone, dueDates);

      expect(pageHtml).toContain('data-initial-month="2026-03"');
      for (const html of [pageHtml, queueHtml]) {
        expect(html).toContain('1 overdue');
        expect(html).toContain('1 due today');
        expect(html).toContain('1 scheduled');
      }
    }
  );
});
