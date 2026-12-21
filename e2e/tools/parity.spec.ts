import { expect, test, type BrowserContext, type Page, type Route } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  createAccountViaAPI,
  createCategoryViaAPI,
  generateTestId,
  setBudgetViaAPI,
} from '../helpers';

/**
 * Reload parity: after each control change, the visible text of <main> must equal a fresh
 * load of the same URL, and no script may toggle a `hidden` class on breakpoint markup.
 * Run on demand and before releases (`bun run parity`); not part of the E2E gate.
 */

const WIDTHS = [390, 1440];
const BUDGET_PERIOD = { month: 1, year: 2020 };
const BUDGET_URL = `/budget?year=${BUDGET_PERIOD.year}&month=${BUDGET_PERIOD.month}`;
const BUDGET_REGIONS = ['summary', 'allocation', 'table', 'advice'] as const;
const SKELETON_WIDTHS = [390, 820, 1100, 1440];
const outDir = join(process.cwd(), 'test-results', 'parity');

type Step = { name: string; run: (page: Page) => Promise<void> };
type StepResult = { page: string; width: number; step: string; url: string; same: boolean };

type Check = { check: string; width?: number; detail: string; pass: boolean };

// One file per test, so a failing test (which restarts the worker) keeps the others' results
function record(name: string, entry: { results?: StepResult[]; checks?: Check[] }): void {
  const dir = join(outDir, process.env.PARITY_LABEL ?? 'run');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${name.replace(/[^\w]+/g, '-')}.json`), JSON.stringify(entry, null, 2));
}

// Logs any change of the `hidden` class on an element that also carries a breakpoint
// display class, the pattern behind the duplicate summary on /transactions (#518).
const HIDDEN_TOGGLE_HOOK = `
  window.__hiddenToggles = [];
  const responsive = /(^|\\s)(max-)?(sm|md|lg|xl|2xl):(hidden|block|flex|grid|inline|inline-flex|inline-block|table|contents)(\\s|$)/;
  const has = (value) => /(^|\\s)hidden(\\s|$)/.test(value || '');
  new MutationObserver((records) => {
    for (const record of records) {
      const now = record.target.getAttribute('class') || '';
      if (has(record.oldValue) !== has(now) && responsive.test(now)) {
        window.__hiddenToggles.push((record.target.id ? '#' + record.target.id + ' ' : '') + now);
      }
    }
  }).observe(document, { attributes: true, attributeFilter: ['class'], attributeOldValue: true, subtree: true });
`;

function trackRequests(page: Page): () => number {
  let inflight = 0;
  const isPartial = (url: string) => url.includes('_render=html');
  page.on('request', (request) => {
    if (isPartial(request.url())) inflight++;
  });
  const done = (request: { url: () => string }) => {
    if (isPartial(request.url())) inflight = Math.max(0, inflight - 1);
  };
  page.on('requestfinished', done);
  page.on('requestfailed', done);
  return () => inflight;
}

async function settle(page: Page, inflight: () => number): Promise<void> {
  // Search waits 300ms before it fetches; give a debounced request time to start
  await page.waitForTimeout(400);
  await expect
    .poll(
      async () =>
        inflight() === 0 &&
        (await page.locator('main [aria-busy="true"]').count()) === 0 &&
        (await page.locator('main .animate-pulse:visible').count()) === 0,
      { timeout: 15_000, intervals: [100, 200] }
    )
    .toBe(true);
  // Let the row stagger and report fades finish
  await page.waitForTimeout(500);
}

async function mainText(page: Page): Promise<string> {
  return page.evaluate(() => {
    const main = document.querySelector('main');
    if (!main) return '';
    // Live regions say "Loading…" or "Showing N" after a reload and nothing on a fresh load
    const live = Array.from(
      main.querySelectorAll<HTMLElement>(
        '[aria-live]:not([data-forecast-readout]), .sr-only[role="status"], [data-forecast-assumption-status]'
      )
    );
    const saved = live.map((el) => el.textContent);
    live.forEach((el) => (el.textContent = ''));
    const text = main.innerText.replace(/\s+/g, ' ').trim();
    live.forEach((el, i) => (el.textContent = saved[i]));
    return text;
  });
}

async function freshText(context: BrowserContext, url: string, width: number): Promise<string> {
  const fresh = await context.newPage();
  await fresh.setViewportSize({ width, height: 900 });
  const inflight = trackRequests(fresh);
  await fresh.goto(url, { waitUntil: 'load' });
  await settle(fresh, inflight);
  const text = await mainText(fresh);
  await fresh.close();
  return text;
}

function firstDiff(a: string, b: string): string {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return `after reload: …${a.slice(Math.max(0, i - 40), i + 80)}…\nfresh load:   …${b.slice(Math.max(0, i - 40), i + 80)}…`;
}

const visible = (page: Page, selector: string) => page.locator(`${selector}:visible`).first();

async function openFilters(page: Page): Promise<void> {
  await visible(page, '[data-filter-sheet-open]').click();
  await expect(page.locator('dialog[data-filter-sheet]')).toBeVisible();
}

async function closeSheet(page: Page): Promise<void> {
  if (await page.locator('dialog[data-filter-sheet][open]').count())
    await page.keyboard.press('Escape');
}

const TRANSACTION_STEPS: Step[] = [
  { name: 'type: income', run: (p) => visible(p, '[data-filter-type="income"]').click() },
  { name: 'period: previous', run: (p) => visible(p, '[data-period-nav="prev"]').click() },
  { name: 'type: expense', run: (p) => visible(p, '[data-filter-type="expense"]').click() },
  { name: 'period: next', run: (p) => visible(p, '[data-period-nav="next"]').click() },
  {
    name: 'search: "a"',
    run: async (p) => {
      // From lg the search sits in the toolbar; below it, in the Filters sheet
      const toolbarSearch = p.locator('#search-input:visible');
      if (await toolbarSearch.count()) {
        await toolbarSearch.fill('a');
        return;
      }
      await openFilters(p);
      await p.locator('dialog[data-filter-sheet] [data-sheet-search]').fill('a');
      await p
        .locator('dialog[data-filter-sheet]')
        .getByRole('button', { name: 'Show results' })
        .click();
      await closeSheet(p);
    },
  },
  {
    name: 'clear filters',
    run: async (p) => {
      await openFilters(p);
      await p.locator('dialog[data-filter-sheet] [data-clear-filters]').click();
      await closeSheet(p);
    },
  },
  {
    name: 'period: previous (for paging)',
    run: (p) => visible(p, '[data-period-nav="prev"]').click(),
  },
  {
    name: 'pagination: next',
    run: async (p) => {
      const next = visible(p, '[data-pagination-next]');
      if ((await next.count()) && (await next.isEnabled())) await next.click();
    },
  },
  {
    name: 'pagination: previous',
    run: async (p) => {
      const prev = visible(p, '[data-pagination-prev]');
      if ((await prev.count()) && (await prev.isEnabled())) await prev.click();
    },
  },
];

const REPORT_STEPS: Step[] = [
  { name: 'period: previous', run: (p) => visible(p, '[data-period-nav="prev"]').click() },
  { name: 'period: previous again', run: (p) => visible(p, '[data-period-nav="prev"]').click() },
  { name: 'period: next', run: (p) => visible(p, '[data-period-nav="next"]').click() },
  { name: 'range: yearly', run: (p) => visible(p, '[data-range="yearly"]').click() },
  { name: 'range: monthly', run: (p) => visible(p, '[data-range="monthly"]').click() },
];

async function seedParityBudget(page: Page): Promise<string> {
  const { id } = await createCategoryViaAPI(page.request, {
    name: `Parity budget ${generateTestId()}`,
    type: 'expense',
  });
  await setBudgetViaAPI(page.request, id, 900_000, 'IDR', BUDGET_PERIOD.month, BUDGET_PERIOD.year);
  return id;
}

async function editBudget(page: Page, categoryId: string, amount: number): Promise<void> {
  const ledger = budgetRegion(page, 'table');
  await expect(ledger).toHaveCount(1);
  const edit = ledger
    .getByTestId('budget-table-edit-btn')
    .and(page.locator(`[data-budget-editable="${categoryId}"]`));
  await edit.click();
  const input = page.locator('[data-inline-edit-input]');
  await expect(input).toBeVisible();
  await input.fill(String(amount));
  await page.locator('[data-inline-edit-save]').click();
  await expect(input).toBeHidden({ timeout: 10_000 });
  await expect(edit).toHaveAttribute('data-budget-raw', new RegExp(`^${amount}(?:[.]0+)?$`));
  await expect(edit).toBeFocused();
  const rows = ledger.getByTestId('budget-table-row');
  const visibleRows = await rows.filter({ visible: true }).count();
  await expect(
    page.getByRole('status').and(page.locator('[data-budget-filter-status]'))
  ).toHaveText(`${visibleRows} of ${await rows.count()} categories`);
}

async function budgetSteps(page: Page): Promise<Step[]> {
  const id = await seedParityBudget(page);
  return [
    { name: 'edit: test budget', run: (p) => editBudget(p, id, 1_234_000) },
    { name: 'edit: test budget again', run: (p) => editBudget(p, id, 2_345_000) },
  ];
}

const HISTORY_STEPS: Step[] = [
  { name: 'view: trends', run: (p) => visible(p, '[data-view-tab="trends"]').click() },
  { name: 'range: 3mo', run: (p) => visible(p, '[data-month-range="3"]').click() },
  { name: 'range: 12mo', run: (p) => visible(p, '[data-month-range="12"]').click() },
  { name: 'view: monthly', run: (p) => visible(p, '[data-view-tab="monthly"]').click() },
];

// Template actions sit in a dropdown menu; click the first one that matches without opening it
async function templateAction(page: Page, action: 'pause' | 'resume'): Promise<void> {
  const button = page.locator(`[data-template-action="${action}"]`).first();
  if (!(await button.count())) return;
  await button.evaluate((element) => (element as HTMLButtonElement).click());
  await page.waitForResponse((response) => response.url().includes('/api/recurring/overview'));
}

const RECURRING_STEPS: Step[] = [
  { name: 'queue: income', run: (p) => visible(p, '[data-pending-filter="income"]').click() },
  { name: 'period: next', run: (p) => visible(p, '[data-period-nav="next"]').click() },
  { name: 'view: calendar', run: (p) => visible(p, '[data-recurring-view="calendar"]').click() },
  { name: 'period: previous', run: (p) => visible(p, '[data-period-nav="prev"]').click() },
  { name: 'view: list', run: (p) => visible(p, '[data-recurring-view="list"]').click() },
  { name: 'queue: all', run: (p) => visible(p, '[data-pending-filter="all"]').click() },
  { name: 'templates: expense', run: (p) => visible(p, '[data-filter-type="expense"]').click() },
  {
    name: 'templates: search "a"',
    run: (p) => visible(p, 'input[data-template-search]').fill('a'),
  },
  { name: 'templates: income', run: (p) => visible(p, '[data-filter-type="income"]').click() },
  {
    name: 'templates: search cleared',
    run: (p) => visible(p, 'input[data-template-search]').fill(''),
  },
  { name: 'template: pause', run: (p) => templateAction(p, 'pause') },
  { name: 'template: resume', run: (p) => templateAction(p, 'resume') },
];

// The forecast pages submit a GET form or follow a link, so each step is a navigation
function navigation(action: (page: Page) => Promise<void>): (page: Page) => Promise<void> {
  return async (page) => {
    const before = page.url();
    await action(page);
    // A soft navigation fires no load event, and waitForURL waits for one
    await expect.poll(() => page.url(), { timeout: 15_000 }).not.toBe(before);
    await page.waitForLoadState('domcontentloaded');
  };
}

const forecastRange = (label: string) =>
  navigation((p) =>
    p.locator('[aria-label="Forecast range"] a:visible', { hasText: label }).click()
  );

const RECURRING_FORECAST_STEPS: Step[] = [
  {
    name: 'type: income',
    run: navigation((p) => visible(p, '[data-filter-type-btn="income"]').click()),
  },
  { name: 'range: 6M', run: forecastRange('6M') },
  { name: 'include paused', run: navigation((p) => visible(p, '[data-show-paused]').click()) },
  {
    name: 'type: expense',
    run: navigation((p) => visible(p, '[data-filter-type-btn="expense"]').click()),
  },
  { name: 'range: 24M', run: forecastRange('24M') },
  { name: 'exclude paused', run: navigation((p) => visible(p, '[data-show-paused]').click()) },
];

// Each width creates its own category, so the steps share its name through this variable
let categoryName = '';
const categoryRow = (page: Page, name: string) =>
  page.locator('[data-island-region="table"] tr', { hasText: name });

async function saveCategoryModal(page: Page, name: string): Promise<void> {
  const modal = page.locator('#account-category-modal');
  await modal.locator('[name="name"]').fill(name);
  await modal.locator('button[type="submit"]').click();
  await expect(modal).toBeHidden({ timeout: 10_000 });
  await expect(categoryRow(page, name)).toBeVisible({ timeout: 10_000 });
}

async function searchCategories(page: Page, query: string): Promise<void> {
  const input = page.locator('#account-category-search');
  await input.fill(query);
  await input.press('Enter');
}

const CATEGORY_STEPS: Step[] = [
  {
    name: 'create category',
    run: async (p) => {
      categoryName = `Parity ${Date.now()}`;
      await p.locator('[data-testid="create-account-category-btn"]').click();
      await saveCategoryModal(p, categoryName);
    },
  },
  {
    name: 'edit category',
    run: async (p) => {
      await categoryRow(p, categoryName).locator('[data-action="edit-account-category"]').click();
      categoryName = `${categoryName} edited`;
      await saveCategoryModal(p, categoryName);
    },
  },
  { name: 'search: new category', run: (p) => searchCategories(p, categoryName) },
  {
    name: 'tab: liabilities (empty)',
    run: (p) => p.locator('[data-tab-value="liability"]').click(),
  },
  { name: 'tab: accounts', run: (p) => p.locator('[data-tab-value="account"]').click() },
  { name: 'search cleared', run: (p) => searchCategories(p, '') },
  {
    name: 'delete category',
    run: async (p) => {
      await categoryRow(p, categoryName).locator('[data-action="delete-account-category"]').click();
      await p.locator('[data-testid="confirm-delete-btn"]').click();
      await expect(categoryRow(p, categoryName)).toHaveCount(0, { timeout: 10_000 });
    },
  },
];

// Compare the refreshed forecast with a fresh load after restoring the default view.
let savedApy = '';

const forecastFigures = (page: Page) =>
  page.locator('[data-island-region="summary"] [data-summary-value]:visible').allInnerTexts();

async function saveApy(page: Page, value: string): Promise<void> {
  const input = page.getByTestId('forecast-apy');
  const toggle = page.getByTestId('forecast-assumptions-toggle');
  const before = await forecastFigures(page);
  const path = page.getByTestId('forecast-series-trajectory-full-plannedBalance');
  const beforePath = await path.getAttribute('d');
  if (!(await input.isVisible())) await toggle.click();

  const reload = page.waitForResponse(
    (response) =>
      response.ok() &&
      response.url().includes('/api/forecast?') &&
      response.url().includes('_render=html')
  );
  await input.fill(value);
  await page.getByTestId('forecast-apply').click();
  await reload;
  await expect(page.getByTestId('forecast-saved-apy')).toHaveAttribute('data-rate', value);
  await expect.poll(() => forecastFigures(page)).not.toEqual(before);
  await expect.poll(() => path.getAttribute('d')).not.toEqual(beforePath);

  const month = page.getByTestId('forecast-month');
  const inspected = await month.inputValue();
  const ending = await month.locator('option').last().getAttribute('value');
  if (!ending) throw new Error('No ending month in the Forecast');
  await month.selectOption(ending);
  const plotted = page
    .getByTestId(`forecast-month-values-trajectory-full-${ending}`)
    .locator('dd')
    .nth(1);
  const ledger = page.locator(`[data-ledger-month-row="${ending}"] dd`).first();
  await expect(plotted).toHaveText((await ledger.textContent())?.trim() ?? '');
  await month.selectOption(inspected);
  await toggle.click();
}

const FORECAST_STEPS: Step[] = [
  {
    name: 'apy: raised by 1.5',
    run: async (p) => {
      savedApy = await p.getByTestId('forecast-apy').inputValue();
      await saveApy(p, String(Number(savedApy) + 1.5));
    },
  },
  { name: 'apy: restored', run: (p) => saveApy(p, savedApy) },
];

const CALCULATOR_STEPS: Step[] = [
  { name: 'tab: loan', run: (p) => visible(p, '[data-tab-id="loan"]').click() },
  { name: 'tab: savings', run: (p) => visible(p, '[data-tab-id="savings"]').click() },
  { name: 'tab: compound', run: (p) => visible(p, '[data-tab-id="compound"]').click() },
];

const PAGES: Array<{
  path: string;
  steps: Step[] | ((page: Page) => Promise<Step[]>);
  widths?: number[];
}> = [
  { path: '/calculators', steps: CALCULATOR_STEPS },
  { path: '/accounts', steps: [] },
  { path: '/transactions', steps: TRANSACTION_STEPS },
  { path: '/reports', steps: REPORT_STEPS },
  { path: '/reports/expenses', steps: REPORT_STEPS },
  { path: '/reports/income', steps: REPORT_STEPS },
  // 1100px: Budget Allocations opens from the summary's width, which a reload must re-read
  { path: '/budget', steps: budgetSteps, widths: [390, 1100, 1440] },
  { path: '/budget/history', steps: HISTORY_STEPS },
  { path: '/recurring', steps: RECURRING_STEPS },
  { path: '/recurring/forecast', steps: RECURRING_FORECAST_STEPS },
  { path: '/forecast', steps: FORECAST_STEPS },
  { path: '/accounts/categories', steps: CATEGORY_STEPS },
];

for (const { path, steps, widths = WIDTHS } of PAGES) {
  for (const width of widths) {
    test(`${path} at ${width}px: every reload matches a fresh load`, async ({ page, context }) => {
      const activeSteps = typeof steps === 'function' ? await steps(page) : steps;
      test.setTimeout(activeSteps.length * 30_000);
      await page.addInitScript(HIDDEN_TOGGLE_HOOK);
      if (path === '/budget') {
        // Exercise the current ledger with a saved preference from the old views.
        await page.addInitScript(() => localStorage.setItem('budget-view-mode', 'table'));
      }
      await page.setViewportSize({ width, height: 900 });
      const inflight = trackRequests(page);
      await page.goto(path === '/budget' ? BUDGET_URL : path, { waitUntil: 'load' });
      await settle(page, inflight);

      const failures: string[] = [];
      const results: StepResult[] = [];
      for (const step of activeSteps) {
        await step.run(page);
        await settle(page, inflight);
        const url = page.url();
        const [after, fresh] = [await mainText(page), await freshText(context, url, width)];
        results.push({ page: path, width, step: step.name, url, same: after === fresh });
        if (after !== fresh) failures.push(`${step.name} (${url})\n${firstDiff(after, fresh)}`);
      }

      const toggles = await page.evaluate(
        () => (window as unknown as { __hiddenToggles: string[] }).__hiddenToggles
      );
      record(`${path} ${width} steps`, {
        results,
        checks: [
          {
            check: 'hidden class toggled on breakpoint markup',
            width,
            detail: `${path}: ${toggles.join(' | ') || 'none'}`,
            pass: toggles.length === 0,
          },
        ],
      });

      expect(failures, failures.join('\n\n')).toEqual([]);
      expect(toggles).toEqual([]);
    });
  }
}

/** Holds every matching request until release() is called. */
async function holdRequests(page: Page, pattern: string) {
  const held: Route[] = [];
  let holding = true;
  await page.route(pattern, (route) => {
    if (holding) held.push(route);
    else void route.continue().catch(() => {});
  });
  return {
    count: () => held.length,
    requestAt: (index: number) => held[index]?.request(),
    release: async () => {
      holding = false;
      for (const route of held) await route.continue().catch(() => {});
      await page.unroute(pattern);
    },
  };
}

// Boxes of the page's main blocks, to compare layout between two builds
async function layoutBoxes(page: Page) {
  return page.evaluate(() => {
    const box = (selector: string) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return [r.top, r.height].map((n) => Math.round(n * 10) / 10);
    };
    return {
      summary: box('#transaction-summary'),
      listCard: box('#transaction-list-card'),
      list: box('#transaction-list'),
      pagination: box('#pagination-container'),
    };
  });
}

async function loadingState(page: Page) {
  return page.evaluate(() => {
    const region = document.getElementById('transaction-summary')!;
    const cover = document.querySelector(
      '#summary-cards-skeleton, [data-island-skeleton="summary"]'
    )!;
    const grid = document.getElementById('summary-cards-container')!;
    const listSkeleton = document.querySelector(
      '#transaction-list-skeleton, [data-island-skeleton="list"]'
    )!;
    const list = document.getElementById('transaction-list')!;
    const pagination = document.getElementById('pagination-container')!;
    const blocked = (el: Element) =>
      el.closest('[inert]') !== null || getComputedStyle(el).pointerEvents === 'none';
    return {
      summaryRegion: Math.round(region.getBoundingClientRect().height * 10) / 10,
      summarySkeleton: Math.round(cover.getBoundingClientRect().height * 10) / 10,
      oldCardsVisible:
        getComputedStyle(grid).display !== 'none' &&
        getComputedStyle(region).visibility !== 'hidden',
      // The summary cards fade out with a transition, so the skeleton must paint after them
      summarySkeletonOnTop: Boolean(
        region.compareDocumentPosition(cover) & Node.DOCUMENT_POSITION_FOLLOWING
      ),
      listSkeletonShown: getComputedStyle(listSkeleton).display !== 'none',
      listOpacity: Number(getComputedStyle(list).opacity),
      listBlocked: blocked(list),
      paginationBlocked: blocked(pagination),
    };
  });
}

const shotDir = process.env.PARITY_SHOTS;

for (const width of SKELETON_WIDTHS) {
  test(`/transactions at ${width}px: loading state with the request held open`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const inflight = trackRequests(page);
    await page.goto('/transactions', { waitUntil: 'load' });
    await settle(page, inflight);
    const idle = await layoutBoxes(page);
    if (shotDir) await page.screenshot({ path: join(shotDir, `transactions-${width}-idle.png`) });

    const hold = await holdRequests(page, '**/api/transactions?*_render=html*');
    await visible(page, '[data-filter-type="income"]').click();
    await expect.poll(hold.count).toBe(1);
    await expect(
      page.locator('#summary-cards-skeleton, [data-island-skeleton="summary"]').first()
    ).toBeVisible();
    const held = await loadingState(page);
    const heldBoxes = await layoutBoxes(page);
    if (shotDir)
      await page.screenshot({ path: join(shotDir, `transactions-${width}-loading.png`) });
    await hold.release();
    await settle(page, inflight);

    // The old rows stay where they were, dimmed; a skeleton above them pushed the list ~400px down
    const shifted = (Object.keys(idle) as Array<keyof typeof idle>).filter(
      (key) => JSON.stringify(idle[key]) !== JSON.stringify(heldBoxes[key])
    );
    const pass =
      Math.abs(held.summaryRegion - held.summarySkeleton) < 1 &&
      !held.oldCardsVisible &&
      held.summarySkeletonOnTop &&
      !held.listSkeletonShown &&
      held.listOpacity === 0.5 &&
      held.listBlocked &&
      !held.paginationBlocked &&
      shifted.length === 0;
    record(`loading ${width}`, {
      checks: [
        {
          check: 'loading state, request held open',
          width,
          detail: JSON.stringify({ held, idle, heldBoxes, shifted }),
          pass,
        },
      ],
    });
    expect(pass, JSON.stringify({ held, idle, heldBoxes, shifted })).toBe(true);
  });
}

for (const width of WIDTHS) {
  test(`/transactions at ${width}px: an empty list reloads behind the skeleton`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const inflight = trackRequests(page);
    await page.goto('/transactions?search=zzzz-no-such-transaction', { waitUntil: 'load' });
    await settle(page, inflight);
    await expect(page.locator('#empty-state')).toBeVisible();

    const hold = await holdRequests(page, '**/api/transactions?*_render=html*');
    await visible(page, '[data-filter-type="income"]').click();
    await expect.poll(hold.count).toBe(1);
    const held = await page.evaluate(() => {
      const shown = (el: Element | null) => !!el && el.getClientRects().length > 0;
      return {
        skeleton: shown(document.querySelector('[data-island-skeleton="list"]')),
        emptyState: shown(document.getElementById('empty-state')),
      };
    });
    if (shotDir)
      await page.screenshot({ path: join(shotDir, `transactions-${width}-empty-loading.png`) });
    await hold.release();
    await settle(page, inflight);
    const after = await page.evaluate(() => ({
      skeleton: !!document.querySelector('[data-island-skeleton="list"]')?.getClientRects().length,
      emptyState: !!document.getElementById('empty-state')?.getClientRects().length,
    }));

    // With no rows to keep, the skeleton takes the empty state's place instead of stacking on it
    const pass = held.skeleton && !held.emptyState && !after.skeleton && after.emptyState;
    record(`loading empty ${width}`, {
      checks: [
        {
          check: 'empty list, request held open',
          width,
          detail: JSON.stringify({ held, after }),
          pass,
        },
      ],
    });
    expect(pass, JSON.stringify({ held, after })).toBe(true);
  });
}

// Accounts that each hold some, not all, of this month's expenses, so dropping a filter shows
async function partialAccountIds(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const ssr = JSON.parse(document.getElementById('transactions-page')!.dataset.ssrData!);
    const [month, year] = String(ssr.filters.month).split('-').map(Number);
    const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const pad = (n: number) => String(n).padStart(2, '0');
    const query = new URLSearchParams({
      type: 'expense',
      start_date: `${year}-${pad(month)}-01`,
      end_date: `${year}-${pad(month)}-${pad(last)}`,
      limit: '100',
    });
    const body = await (await fetch(`/api/transactions?${query}`)).json();
    const rows: Array<{ account: { id: string } }> = body.data.transactions;
    const counts = new Map<string, number>();
    rows.forEach((row) => counts.set(row.account.id, (counts.get(row.account.id) ?? 0) + 1));
    return [...counts]
      .filter(([, n]) => n < rows.length)
      .sort((a, b) => b[1] - a[1])
      .map(([id]) => id);
  });
}

for (const width of WIDTHS) {
  test(`/transactions at ${width}px: a lone account_id survives a reload`, async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const inflight = trackRequests(page);
    await page.goto('/transactions', { waitUntil: 'load' });
    await settle(page, inflight);
    const [accountId, otherAccountId] = await partialAccountIds(page);
    expect(otherAccountId, 'seed data needs two accounts with part of the month').toBeTruthy();

    await page.goto(`/transactions?account_id=${accountId}`, { waitUntil: 'load' });
    await settle(page, inflight);
    await visible(page, '[data-filter-type="income"]').click();
    await settle(page, inflight);
    await visible(page, '[data-filter-type="expense"]').click();
    await settle(page, inflight);

    const url = page.url();
    const [after, fresh] = [await mainText(page), await freshText(context, url, width)];
    const kept = new URL(url).searchParams.get('account_id') === accountId;
    const pass = kept && after === fresh;
    record(`account_id ${width}`, {
      checks: [
        {
          check: 'lone account_id after two type changes',
          width,
          detail: `${url}: ${after === fresh ? 'list matches a fresh load' : firstDiff(after, fresh)}`,
          pass,
        },
      ],
    });
    expect(kept, url).toBe(true);
    expect(after, firstDiff(after, fresh)).toBe(fresh);

    // Picking another account in the filter replaces the lone account_id instead of ANDing with it
    await page.evaluate((id) => {
      window.dispatchEvent(
        new CustomEvent('filterChange', { detail: { type: 'account_ids', value: [id] } })
      );
    }, otherAccountId);
    await settle(page, inflight);
    const picked = new URL(page.url()).searchParams;
    expect(picked.get('account_id'), page.url()).toBeNull();
    expect(picked.get('account_ids')).toBe(otherAccountId);
    await expect(page.locator('#empty-state')).toHaveCount(0);
  });
}

function budgetRegion(page: Page, name: (typeof BUDGET_REGIONS)[number] | 'copy-action') {
  return page.locator(`[data-island-region="${name}"]`);
}

async function expectBudgetRegionsBusy(page: Page, busy: boolean) {
  for (const name of BUDGET_REGIONS) {
    const region = budgetRegion(page, name);
    await expect(region).toHaveCount(1);
    await expect(region).toHaveJSProperty('inert', busy);
    if (busy) await expect(region).toHaveAttribute('aria-busy', 'true');
    else await expect(region).not.toHaveAttribute('aria-busy', 'true');
  }
}

const updateBudget = (page: Page) =>
  page.evaluate(() => document.dispatchEvent(new CustomEvent('budget-updated', { detail: {} })));

async function releaseBudgetRefresh(
  page: Page,
  hold: Awaited<ReturnType<typeof holdRequests>>,
  index: number
) {
  const resumed = hold.requestAt(index);
  const response = page.waitForResponse((candidate) => candidate.request() === resumed);
  await hold.release();
  expect((await response).ok()).toBe(true);
}

for (const width of WIDTHS) {
  test(`/budget at ${width}px: an aborted reload keeps the regions busy`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await seedParityBudget(page);
    const inflight = trackRequests(page);
    await page.goto(BUDGET_URL, { waitUntil: 'load' });
    await settle(page, inflight);
    await expectBudgetRegionsBusy(page, false);

    const hold = await holdRequests(page, '**/api/budget/overview?*_render=html*');
    await updateBudget(page);
    await expect.poll(hold.count).toBe(1);
    await expectBudgetRegionsBusy(page, true);

    const first = hold.requestAt(0);
    const aborted = page.waitForEvent('requestfailed', (request) => request === first);
    await updateBudget(page);
    await expect.poll(hold.count).toBe(2);
    await aborted;
    await expectBudgetRegionsBusy(page, true);

    await releaseBudgetRefresh(page, hold, 1);
    await settle(page, inflight);
    await expectBudgetRegionsBusy(page, false);
    await expect(page.locator('main [data-island-region][inert]')).toHaveCount(0);
    record(`loading budget ${width}`, {
      checks: [
        {
          check: 'all four regions remain busy after the first request aborts',
          width,
          detail: BUDGET_REGIONS.join(', '),
          pass: true,
        },
      ],
    });
  });
}

for (const width of WIDTHS) {
  for (const mode of ['card', 'table'] as const) {
    test(`/accounts at ${width}px: stored ${mode} view opens the current ledger`, async ({
      page,
    }) => {
      await page.addInitScript(
        (stored) => window.localStorage.setItem('accounts-view-mode', stored),
        mode
      );
      const name = `Parity account ${generateTestId()}`;
      const { id } = await createAccountViaAPI(page.request, {
        name,
        type: 'cash',
        balance: 200_000,
      });
      const { id: secondId } = await createAccountViaAPI(page.request, {
        name: `Parity account ${generateTestId()}`,
        type: 'cash',
        balance: 400_000,
      });
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/accounts', { waitUntil: 'load' });

      expect(await page.evaluate(() => localStorage.getItem('accounts-view-mode'))).toBe(mode);
      const ledger = page.getByTestId('account-list');
      await expect(ledger).toHaveCount(1);
      const rows = ledger.locator('[data-account-row]');
      const ids = await rows.evaluateAll((items) =>
        items.map((item) => item.getAttribute('data-account-row'))
      );
      expect(ids).toEqual(expect.arrayContaining([id, secondId]));
      expect(new Set(ids).size).toBe(ids.length);
      await expect(page.locator('[data-view="card"], [data-view="table"]')).toHaveCount(0);

      const row = rows.and(page.locator(`[data-account-row="${id}"]`));
      await expect(row.getByTestId('account-name')).toHaveText(name);
      await row.locator('[data-account-open]').click();
      const details = page.locator(
        width < 1024 ? 'dialog[data-account-sheet]' : '[data-account-panel]'
      );
      await expect(details).toBeVisible();
      await expect(details.getByText(name, { exact: true }).first()).toBeVisible();
      record(`accounts view ${width} ${mode}`, {
        checks: [
          {
            check: `stored ${mode} view still opens the current ledger details`,
            width,
            detail: `${ids.length} unique accounts`,
            pass: true,
          },
        ],
      });
    });
  }
}

for (const path of [
  '/transactions',
  '/reports',
  '/reports/expenses',
  '/reports/income',
  '/recurring',
]) {
  test(`${path}: two quick period changes with a slow first response end in step`, async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const inflight = trackRequests(page);
    await page.goto(path, { waitUntil: 'load' });
    await settle(page, inflight);

    let calls = 0;
    await page.route('**/api/**_render=html*', async (route) => {
      if (calls++ === 0) await new Promise((resolve) => setTimeout(resolve, 2_000));
      await route.continue().catch(() => {});
    });
    await visible(page, '[data-period-nav="prev"]').click();
    await visible(page, '[data-period-nav="prev"]').click();
    await page.waitForTimeout(2_500);
    await settle(page, inflight);
    await page.unrouteAll({ behavior: 'ignoreErrors' });

    const [after, fresh] = [await mainText(page), await freshText(context, page.url(), 1440)];
    record(`race ${path}`, {
      checks: [
        {
          check: 'two quick period changes, first response delayed 2s',
          width: 1440,
          detail: `${path}: ${after === fresh ? 'header and figures match a fresh load' : firstDiff(after, fresh)}`,
          pass: after === fresh,
        },
      ],
    });
    expect(after, firstDiff(after, fresh)).toBe(fresh);
  });
}

test('/budget: a held reload dims the content regions and leaves the copy button usable', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedParityBudget(page);
  const inflight = trackRequests(page);
  await page.goto(BUDGET_URL, { waitUntil: 'load' });
  await settle(page, inflight);
  await expectBudgetRegionsBusy(page, false);

  const hold = await holdRequests(page, '**/api/budget/overview?*_render=html*');
  await updateBudget(page);
  await expect.poll(hold.count).toBe(1);
  await expectBudgetRegionsBusy(page, true);
  for (const name of BUDGET_REGIONS) {
    await expect(budgetRegion(page, name)).toHaveCSS('opacity', '0.5');
  }

  const copyRegion = budgetRegion(page, 'copy-action');
  await expect(copyRegion).toHaveCount(1);
  await expect(copyRegion).toHaveJSProperty('inert', false);
  await expect(copyRegion).not.toHaveAttribute('aria-busy', 'true');
  await page.getByRole('button', { name: 'More budget actions' }).click();
  const copyButton = copyRegion.getByTestId('copy-budget-btn');
  await expect(copyButton).toBeEnabled();
  await copyButton.evaluate((button) => button.setAttribute('data-parity-before-refresh', 'true'));
  await copyButton.click();
  const copyDialog = page.locator('dialog#copy-budget-modal');
  await expect(copyDialog).toBeVisible();
  await expectBudgetRegionsBusy(page, true);
  await page.keyboard.press('Escape');
  await expect(copyDialog).toBeHidden();

  await releaseBudgetRefresh(page, hold, 0);
  await settle(page, inflight);
  await expectBudgetRegionsBusy(page, false);
  await expect(page.locator('main [data-island-region][inert]')).toHaveCount(0);
  for (const name of BUDGET_REGIONS) {
    await expect(budgetRegion(page, name)).toHaveCSS('opacity', '1');
  }
  await page.getByRole('button', { name: 'More budget actions' }).click();
  await expect(copyButton).not.toHaveAttribute('data-parity-before-refresh', 'true');
  await copyButton.click();
  await expect(copyDialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(copyDialog).toBeHidden();

  record('loading budget', {
    checks: [
      {
        check: 'held request dims all four content regions and opens the Copy budget dialog',
        width: 1440,
        detail: BUDGET_REGIONS.join(', '),
        pass: true,
      },
    ],
  });
});

test('/recurring: a held template reload dims only the template list', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const inflight = trackRequests(page);
  await page.goto('/recurring', { waitUntil: 'load' });
  await settle(page, inflight);

  const hold = await holdRequests(page, '**/api/recurring/overview?*_render=html*');
  // The list opens on Income, so Expenses is the tab that reloads it
  await visible(page, '[data-filter-type="expense"]').click();
  await expect.poll(hold.count).toBe(1);
  // The list fades over 200ms (transition-opacity)
  await expect
    .poll(() =>
      page.evaluate(() =>
        Number(
          getComputedStyle(document.querySelector('[data-island-region="templates"]')!).opacity
        )
      )
    )
    .toBe(0.5);
  const held = await page.evaluate(() => {
    const region = (name: string) =>
      document.querySelector<HTMLElement>(`[data-island-region="${name}"]`)!;
    return {
      templatesBusy: region('templates').getAttribute('aria-busy'),
      templatesInert: region('templates').inert,
      statsInert: region('stats').inert,
      pendingInert: region('pending').inert,
      searchUsable: !document.querySelector('input[data-template-search]')!.closest('[inert]'),
    };
  });
  await hold.release();
  await settle(page, inflight);
  const after = await page.evaluate(
    () => document.querySelectorAll('main [data-island-region][inert]').length
  );

  const pass =
    held.templatesBusy === 'true' &&
    held.templatesInert &&
    !held.statsInert &&
    !held.pendingInert &&
    held.searchUsable &&
    after === 0;
  record('loading recurring', {
    checks: [
      {
        check: 'recurring loading state, template request held open',
        width: 1440,
        detail: JSON.stringify({ held, inertAfter: after }),
        pass,
      },
    ],
  });
  expect(pass, JSON.stringify({ held, after })).toBe(true);
});

test('/budget/history: the footnote spinner follows a held trends reload', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const inflight = trackRequests(page);
  await page.goto('/budget/history', { waitUntil: 'load' });
  await settle(page, inflight);

  const shown = () =>
    page.evaluate(() => ({
      spinner: getComputedStyle(document.querySelector('[data-loading-spinner]')!).display,
      icon: getComputedStyle(document.querySelector('[data-history-icon]')!).display,
      tableOpacity: Number(
        getComputedStyle(document.getElementById('budget-history-table-body')!).opacity
      ),
    }));
  const idle = await shown();
  const hold = await holdRequests(page, '**/api/budget/category-trends?*_render=html*');
  await visible(page, '[data-view-tab="trends"]').click();
  await expect.poll(hold.count).toBe(1);
  // The table fades over 200ms (transition-opacity)
  await expect.poll(async () => (await shown()).tableOpacity).toBe(0.5);
  const held = await shown();
  await hold.release();
  await settle(page, inflight);
  const after = await shown();

  const pass =
    idle.spinner === 'none' &&
    idle.icon !== 'none' &&
    held.spinner !== 'none' &&
    held.icon === 'none' &&
    held.tableOpacity === 0.5 &&
    after.spinner === 'none' &&
    after.icon !== 'none';
  record('loading budget history', {
    checks: [
      {
        check: 'history spinner, request held open',
        width: 1440,
        detail: JSON.stringify({ idle, held, after }),
        pass,
      },
    ],
  });
  expect(pass, JSON.stringify({ idle, held, after })).toBe(true);
});

test('/budget/history: trends then monthly with a slow trends response end on monthly', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const inflight = trackRequests(page);
  await page.goto('/budget/history', { waitUntil: 'load' });
  await settle(page, inflight);

  await page.route('**/api/budget/category-trends?*', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    await route.continue().catch(() => {});
  });
  await visible(page, '[data-view-tab="trends"]').click();
  await visible(page, '[data-view-tab="monthly"]').click();
  await page.waitForTimeout(2_500);
  await settle(page, inflight);
  await page.unrouteAll({ behavior: 'ignoreErrors' });

  const [after, fresh] = [await mainText(page), await freshText(context, page.url(), 1440)];
  record('race /budget/history', {
    checks: [
      {
        check: 'trends then monthly, trends response delayed 2s',
        width: 1440,
        detail: `${page.url()}: ${after === fresh ? 'table matches a fresh load' : firstDiff(after, fresh)}`,
        pass: after === fresh,
      },
    ],
  });
  expect(after, firstDiff(after, fresh)).toBe(fresh);
});

// Text parity misses empty bars: ProgressBar's script loads only where the first paint renders one
test('/budget/history: Monthly after a trends first paint fills the progress bars', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const inflight = trackRequests(page);
  await page.goto('/budget/history?view=trends&months=3', { waitUntil: 'load' });
  await settle(page, inflight);
  await visible(page, '[data-view-tab="monthly"]').click();
  await settle(page, inflight);

  const bars = await page.evaluate(() =>
    Array.from(
      document.querySelectorAll<HTMLElement>('#budget-history-table-body [data-target-width]')
    ).map((bar) => ({ target: bar.dataset.targetWidth, width: bar.style.width }))
  );
  const empty = bars.filter((bar) => Number(bar.target) > 0 && parseFloat(bar.width || '0') === 0);
  const pass = bars.length > 0 && empty.length === 0;
  record('bars budget history', {
    checks: [
      {
        check: 'progress bars after trends first paint, then Monthly',
        width: 1440,
        detail: JSON.stringify({
          bars: bars.length,
          empty: empty.length,
          sample: bars.slice(0, 3),
        }),
        pass,
      },
    ],
  });
  expect(pass, JSON.stringify({ bars: bars.length, empty })).toBe(true);
});
