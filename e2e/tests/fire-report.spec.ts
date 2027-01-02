import { randomUUID } from 'node:crypto';
import { DEFAULT_CATEGORY_COLOR } from '../../src/lib/category-colors';
import type { APIRequestContext, Page } from '@playwright/test';
import { makeAccountStale } from '../helpers/account-age';
import {
  createAccountViaAPI,
  createCategoryViaAPI,
  createTransactionViaAPI,
  csrfHeaders,
  registerUserViaAPI,
  setBudgetViaAPI,
} from '../helpers/api-helpers';
import { E2E_BASE_URL } from '../helpers/server-url';
import { expect, test } from './test.fixture';

const VIEWPORTS = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 800 },
] as const;

/** YYYY-MM for a month `offset` months from the current UTC month. */
function monthKey(offset: number): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1))
    .toISOString()
    .slice(0, 7);
}

function monthName(key: string, month: 'long' | 'short' = 'long'): string {
  return new Date(`${key}-01T00:00:00Z`).toLocaleDateString('en-US', {
    month,
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function watchConsole(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(String(error)));
  return errors;
}

/** Sideways scroll a user could reach: the document, and ancestors that do not clip (the app shell clips its off-canvas sidebar). */
async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() => {
    let widest = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    let element = document.querySelector('[data-fire-report]')?.parentElement ?? null;
    while (element) {
      const clips = ['clip', 'hidden'].includes(getComputedStyle(element).overflowX);
      if (!clips) widest = Math.max(widest, element.scrollWidth - element.clientWidth);
      element = element.parentElement;
    }
    return widest;
  });
}

/**
 * Amounts in the report that break across lines or run past the screen or their panel.
 * Also returns how many twelve-digit amounts each panel shows, so the check cannot pass on nothing.
 */
async function amountLayout(page: Page) {
  return page.evaluate(() => {
    const report = document.querySelector('[data-fire-report]')!;
    const broken: string[] = [];
    const large: Record<string, number> = {};
    const walker = document.createTreeWalker(report, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.parentElement?.closest('[data-sim-announce]')) continue;
      const text = node.textContent ?? '';
      for (const match of text.matchAll(/-?(?:Rp|\$)\d[\d.,]*/g)) {
        const range = document.createRange();
        range.setStart(node, match.index);
        range.setEnd(node, match.index + match[0].length);
        const rects = [...range.getClientRects()].filter((rect) => rect.width > 1);
        if (rects.length === 0) continue;
        const parent = node.parentElement!;
        const section = parent.closest('section[data-testid], details') ?? report;
        const panel = parent.closest('[data-kpi]') ?? section;
        const name =
          panel.getAttribute('data-kpi') ??
          parent.closest('table')?.id ??
          section.getAttribute('data-testid') ??
          (section.matches('details') ? 'stale' : 'report');
        if (match[0].replace(/\D/g, '').length >= 12) large[name] = (large[name] ?? 0) + 1;

        const scrolls = parent.closest('[data-table-scroll]') !== null;
        const bounds = panel.getBoundingClientRect();
        const left = Math.min(...rects.map((rect) => rect.left));
        const right = Math.max(...rects.map((rect) => rect.right));
        const wrapped = new Set(rects.map((rect) => Math.round(rect.top))).size > 1;
        const outside =
          !scrolls &&
          (left < bounds.left - 0.5 || right > bounds.right + 0.5 || right > innerWidth);
        if (wrapped || outside) broken.push(`${name}: ${match[0]}`);
      }
    }
    return { broken, large };
  });
}

async function postJson(request: APIRequestContext, path: string, data: unknown) {
  const response = await request.post(`${E2E_BASE_URL}${path}`, {
    headers: await csrfHeaders(request),
    data,
  });
  if (!response.ok()) {
    throw new Error(`POST ${path} failed: ${response.status()} ${await response.text()}`);
  }
  return (await response.json()).data;
}

async function setEmergencyFundMonths(request: APIRequestContext, months: number) {
  const response = await request.put(`${E2E_BASE_URL}/api/settings/fire`, {
    headers: await csrfHeaders(request),
    data: { emergency_fund_months: months },
  });
  if (!response.ok()) throw new Error(`PUT /api/settings/fire failed: ${response.status()}`);
}

const digits = (text: string) => BigInt(text.replace(/\D/g, '') || '0');

test.describe('FIRE report', () => {
  test.describe.configure({ mode: 'serial' });

  const installmentName = `E2E Sofa Plan ${randomUUID().slice(0, 8)}`;
  const staleAccountName = `E2E Old Jar ${randomUUID().slice(0, 8)}`;
  let emergencyFundMonths = 12;

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext({ storageState: 'e2e/.auth/user.json' });
    const request = context.request;
    // The page sets the CSRF cookie the API helpers read
    const page = await context.newPage();
    await page.goto(`${E2E_BASE_URL}/reports`);

    const category = await createCategoryViaAPI(request, {
      name: `E2E Furniture ${randomUUID().slice(0, 8)}`,
      type: 'expense',
    });
    const wallet = await createAccountViaAPI(request, {
      name: `E2E Wallet ${randomUUID().slice(0, 8)}`,
      type: 'cash',
      balance: 2_500_000,
    });
    await postJson(request, '/api/recurring', {
      name: installmentName,
      type: 'expense',
      amount: '750000',
      currency: 'IDR',
      category_id: category.id,
      account_id: wallet.id,
      frequency: 'monthly',
      day_of_month: 5,
      start_date: `${monthKey(1)}-05`,
      total_occurrences: 10,
      is_installment: true,
    });

    const jar = await createAccountViaAPI(request, {
      name: staleAccountName,
      type: 'cash',
      balance: 125_000,
    });
    makeAccountStale(jar.id);

    // A one-month emergency fund leaves cash above it, so "Deploy excess cash" has something
    // to deploy whatever the seeded burn is. Restored when this group ends.
    const settings = await request.get(`${E2E_BASE_URL}/api/settings/fire`);
    emergencyFundMonths = (await settings.json()).data.emergency_fund_months;
    await setEmergencyFundMonths(request, 1);
    await context.close();
  });

  test.afterAll(async ({ browser }) => {
    const context = await browser.newContext({ storageState: 'e2e/.auth/user.json' });
    const page = await context.newPage();
    await page.goto(`${E2E_BASE_URL}/reports`);
    await setEmergencyFundMonths(context.request, emergencyFundMonths);
    await context.close();
  });

  for (const viewport of VIEWPORTS) {
    test(`renders at ${viewport.width}x${viewport.height} without console errors or overflow`, async ({
      page,
    }, testInfo) => {
      const errors = watchConsole(page);
      await page.setViewportSize(viewport);
      await page.goto('/reports/fire');

      const report = page.locator('[data-fire-report]');
      await expect(report.getByTestId('fire-kpis').locator('[data-kpi]')).toHaveCount(5);
      for (const key of [
        'savings-rate',
        'monthly-burn',
        'net-worth',
        'runway',
        'passive-coverage',
      ]) {
        await expect(report.locator(`[data-kpi="${key}"] [data-kpi-value]`)).not.toBeEmpty();
      }
      await expect(report.getByTestId('fire-sim-portfolio')).toHaveText(/\d/);
      await expect(report.locator('[data-kpi="monthly-burn"] [data-kpi-note]')).toHaveText(
        /^Average of \d+ months?(, from [A-Z][a-z]+ \d{4})?$/
      );

      for (const selector of ['[data-sim-chart] canvas', '[data-fire-cashflow-chart] canvas']) {
        const box = await report.locator(selector).boundingBox();
        expect(box?.width ?? 0).toBeGreaterThan(200);
        expect(box?.height ?? 0).toBeGreaterThan(150);
        expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(viewport.width);
      }

      await expect(report.getByTestId('fire-categories')).toBeVisible();
      await expect(report.getByTestId('fire-allocation')).toContainText('By currency');
      await expect(report.getByTestId('fire-safe-to-spend')).toHaveText(/\d/);

      const installment = report.locator('[data-fire-installment]', { hasText: installmentName });
      await expect(installment).toContainText('0 of 10 paid, 10 to go');
      await expect(installment).toContainText('Frees Rp9.000.000 a year once it ends');

      const stale = report.locator('[data-fire-stale]');
      await expect(stale).toContainText('more than 30 days old');
      await stale.locator('summary').click();
      await expect(stale.getByRole('link', { name: new RegExp(staleAccountName) })).toContainText(
        '45 days ago'
      );

      expect(await horizontalOverflow(page)).toBe(0);
      await page.screenshot({
        path: testInfo.outputPath(`fire-report-${viewport.name}.png`),
        fullPage: true,
      });
      expect(errors).toEqual([]);
    });
  }

  for (const viewport of VIEWPORTS) {
    test(`each simulator control changes the portfolio at the target age at ${viewport.width}x${viewport.height}`, async ({
      page,
    }) => {
      const errors = watchConsole(page);
      await page.setViewportSize(viewport);
      await page.goto('/reports/fire');

      const simulator = page.getByTestId('fire-simulator');
      const portfolio = simulator.getByTestId('fire-sim-portfolio');
      const label = simulator.locator('[data-sim-target-label]');
      const returnSlider = simulator.getByLabel('Expected real return');
      const ageSlider = simulator.getByLabel('Target FIRE age');
      const amount = async () => digits(await portfolio.innerText());
      await expect(label).toHaveText(/^Portfolio at age 50, in \d{4}$/);
      const atDefault = await amount();

      // Keyboard only: End moves a range input to its maximum
      await returnSlider.focus();
      await page.keyboard.press('End');
      await expect(simulator.locator('[data-sim-return-output]')).toHaveText('8.0%');
      await expect(returnSlider).toHaveAttribute('aria-valuetext', /8\.0 percent/);
      await expect.poll(amount).toBeGreaterThan(atDefault);
      const atEightPercent = await amount();

      await ageSlider.focus();
      await page.keyboard.press('ArrowRight');
      await expect(simulator.locator('[data-sim-target-output]')).toHaveText('Age 51');
      await expect(label).toHaveText(/^Portfolio at age 51, in \d{4}$/);
      await expect.poll(amount).toBeGreaterThan(atEightPercent);
      const atFiftyOne = await amount();

      await simulator.getByRole('switch', { name: 'Deploy excess cash' }).check();
      await expect.poll(amount).toBeGreaterThan(atFiftyOne);
      const withCash = await amount();

      await simulator.getByRole('switch', { name: 'Redirect ending installments' }).check();
      await expect.poll(amount).toBeGreaterThan(withCash);
      const withRolloff = await amount();

      await simulator.getByLabel(/^Annual trim/).fill('12000000');
      await expect.poll(amount).toBeGreaterThan(withRolloff);
      for (const block of await simulator.locator('[data-sim-result]').all()) {
        await expect(block).toHaveAttribute('aria-busy', 'false');
      }

      // The table is the chart's text equivalent: its row for the target age holds the same figure
      const toggle = simulator.getByRole('button', { name: 'Year-by-year table' });
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      const row = simulator.getByRole('row', { name: /^51 \(\d{4}\)/ });
      await expect(row).toBeVisible();
      await expect(row.getByRole('cell').first()).toHaveText(await portfolio.innerText());

      expect(await horizontalOverflow(page)).toBe(0);
      expect(errors).toEqual([]);
    });
  }

  for (const viewport of VIEWPORTS) {
    test(`the options card answers its controls and follows the simulator at ${viewport.width}x${viewport.height}`, async ({
      page,
    }) => {
      const errors = watchConsole(page);
      await page.setViewportSize(viewport);
      await page.goto('/reports/fire');
      const simulator = page.getByTestId('fire-simulator');
      const card = page.getByTestId('fire-compare');
      const option = (key: string) => card.locator(`[data-compare-option="${key}"]`);
      const keepSaving = option('keep_saving').locator('[data-compare-when]');
      const reaches = (which: 'primary' | 'conservative') =>
        simulator.locator(`[data-sim-reaches-${which}]`);
      const age = (text: string) => text.match(/age (\d+)/i)?.[1];
      const agreesWith = async (which: 'primary' | 'conservative') => {
        await expect(card.locator('[data-sim-result]')).toHaveAttribute('aria-busy', 'false');
        await expect(async () => {
          const simulatorAge = age(await reaches(which).innerText());
          expect(simulatorAge).toBeDefined();
          expect(age(await keepSaving.innerText())).toBe(simulatorAge);
        }).toPass({ timeout: 5000 });
      };

      await agreesWith('primary');

      await simulator.getByLabel('Expected real return').focus();
      await page.keyboard.press('End');
      await expect(card.locator('[data-compare-return]')).toHaveText('8.0%');
      await agreesWith('primary');

      await card.getByText('3.5% (cautious)').click();
      await expect(card.getByLabel('3.5% (cautious)')).toBeChecked();
      await expect(card.locator('[data-sim-result]')).toHaveAttribute('aria-busy', 'false');
      await agreesWith('conservative');

      await card.getByLabel('Stop work by').focus();
      await page.keyboard.press('Home');
      await expect(card.locator('[data-compare-stop-output]')).toHaveText('Age 45');
      await expect(option('stop_saving')).toContainText(/Not by age 45|stop work at 45/);

      await card.getByLabel('Part-time income').focus();
      await page.keyboard.press('End');
      await expect(option('part_time')).toContainText('part-time pay covers all the bills');

      await card.getByRole('button', { name: 'Options by year' }).click();
      await expect(card.getByRole('row', { name: /^60 \(\d{4}\)/ })).toBeVisible();

      expect(await horizontalOverflow(page)).toBe(0);
      expect(errors).toEqual([]);
    });
  }

  test('a change on the options card also refreshes the simulator', async ({ page }) => {
    await page.goto('/reports/fire');
    const simulator = page.getByTestId('fire-simulator');
    const portfolio = simulator.getByTestId('fire-sim-portfolio');
    const before = await portfolio.innerText();
    await page.route(/\/api\/reports\/fire\/projection\?/, (route) => {
      const url = new URL(route.request().url());
      url.searchParams.set('real_return_pct', '8.0');
      return route.continue({ url: url.href });
    });

    await page.getByTestId('fire-compare').getByText('3.5% (cautious)').click();
    await expect(portfolio).not.toHaveText(before);
    await expect(page.locator('[data-compare-return]')).toHaveText('8.0%');
  });

  test('a failed projection keeps the earlier figures, says so, and recovers on retry', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/reports/fire');
    const simulator = page.getByTestId('fire-simulator');
    const portfolio = simulator.getByTestId('fire-sim-portfolio');
    const before = await portfolio.innerText();
    let fail = true;
    let requests = 0;
    await page.route(/\/api\/reports\/fire\/projection\?/, async (route) => {
      requests += 1;
      if (fail) await route.fulfill({ status: 500, body: 'Synthetic projection failure' });
      else await route.continue();
    });

    await simulator.getByLabel('Expected real return').focus();
    await page.keyboard.press('End');
    const error = simulator.locator('[data-sim-error]');
    await expect(error).toBeVisible();
    await expect(error).toContainText(
      'Not updated, still showing the earlier figures. The server had a problem.'
    );
    await expect(error).not.toContainText('Synthetic');
    await expect(portfolio).toHaveText(before);
    await expect(simulator.locator('[data-sim-result]').first()).toHaveAttribute(
      'aria-busy',
      'false'
    );

    fail = false;
    await error.getByRole('button', { name: 'Try again' }).click();
    await expect(error).toBeHidden();
    await expect
      .poll(async () => digits(await portfolio.innerText()))
      .toBeGreaterThan(digits(before));

    // A burst of key presses settles into one request, not one per step
    const settled = requests;
    await simulator.getByLabel('Expected real return').focus();
    for (let step = 0; step < 6; step += 1) await page.keyboard.press('ArrowLeft');
    await expect(simulator.locator('[data-sim-return-output]')).toHaveText('7.4%');
    await expect.poll(() => requests).toBe(settled + 1);
    await page.waitForTimeout(400);
    expect(requests).toBe(settled + 1);
  });

  test('on a phone the projected figure stays in view while each control is used', async ({
    page,
  }) => {
    const viewport = { width: 390, height: 844 };
    await page.setViewportSize(viewport);
    await page.goto('/reports/fire');
    const simulator = page.getByTestId('fire-simulator');
    const portfolio = simulator.getByTestId('fire-sim-portfolio');
    const header = page.locator('[data-app-header]');
    const bottomNav = page.locator('[data-bottom-nav]');

    const controls = [
      simulator.getByLabel('Expected real return'),
      simulator.getByLabel('Target FIRE age'),
      simulator.getByRole('switch', { name: 'Deploy excess cash' }),
      simulator.getByRole('switch', { name: 'Redirect ending installments' }),
      simulator.getByLabel(/^Annual trim/),
    ];
    for (const control of controls) {
      // Centre the control, as a thumb would have it, then use it
      await control.evaluate((element) => element.scrollIntoView({ block: 'center' }));
      await control.focus();
      // Space flips a switch; a digit goes into the trim field; a slider takes an arrow key
      const kind = await control.getAttribute('type');
      await page.keyboard.press(kind === 'checkbox' ? ' ' : kind === 'range' ? 'ArrowRight' : '5');

      const [figure, used, top, bottom] = await Promise.all([
        portfolio.boundingBox(),
        control.boundingBox(),
        header.boundingBox(),
        bottomNav.boundingBox(),
      ]);
      // The control is on screen, and so is the whole figure: below the header, above the tab bar
      expect(used!.y).toBeGreaterThan(top!.y + top!.height);
      expect(used!.y + used!.height).toBeLessThan(bottom!.y);
      expect(figure!.y).toBeGreaterThanOrEqual(top!.y + top!.height);
      expect(figure!.y + figure!.height).toBeLessThanOrEqual(bottom!.y);
      expect(figure!.y + figure!.height).toBeLessThanOrEqual(used!.y);
      await expect(portfolio).toBeInViewport({ ratio: 1 });
    }

    // A header that wraps taller (App Lock, a long title, larger text) must not cover the figure
    await page.addStyleTag({ content: '[data-app-header] > div { height: 7.5rem !important; }' });
    await expect.poll(async () => (await header.boundingBox())!.height).toBeGreaterThan(120);
    for (const control of controls) {
      await control.evaluate((element) => element.scrollIntoView({ block: 'center' }));
      const [figure, top] = await Promise.all([portfolio.boundingBox(), header.boundingBox()]);
      expect(figure!.y).toBeGreaterThanOrEqual(top!.y + top!.height);
      await expect(portfolio).toBeInViewport({ ratio: 1 });
    }
    // Back to the normal header: the block follows it up again
    await page.addStyleTag({ content: '[data-app-header] > div { height: 3.5rem !important; }' });
    await expect.poll(async () => (await header.boundingBox())!.height).toBeLessThan(60);
    await controls[4]!.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    await expect
      .poll(async () => {
        const [figure, top] = await Promise.all([portfolio.boundingBox(), header.boundingBox()]);
        return figure!.y - (top!.y + top!.height);
      })
      .toBeLessThan(40);

    // The busy state and a failure show in the same pinned block
    await page.route(/\/api\/reports\/fire\/projection\?/, (route) =>
      route.fulfill({ status: 500, body: 'Synthetic projection failure' })
    );
    await controls[0]!.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    await controls[0]!.focus();
    await page.keyboard.press('End');
    const error = simulator.locator('[data-sim-error]');
    await expect(error).toBeVisible();
    await expect(error).toBeInViewport({ ratio: 1 });
    await expect(error.getByRole('button', { name: 'Try again' })).toBeInViewport({ ratio: 1 });
  });

  test('the monthly and year tables fit at 1280 and keep their key columns in view at 390', async ({
    page,
  }) => {
    const open = async () => {
      await page.goto('/reports/fire');
      await page.getByRole('button', { name: 'Monthly table' }).click();
      await page.getByRole('button', { name: 'Year-by-year table' }).click();
    };
    const tables = {
      monthly: page.locator('#fire-cashflow-table'),
      yearly: page.locator('#fire-sim-table'),
    };
    const scrollOf = (table: typeof tables.monthly) =>
      table.evaluate((element) => {
        const scroller = element.closest('[data-table-scroll]')!;
        return { content: scroller.scrollWidth, box: scroller.clientWidth };
      });

    await page.setViewportSize({ width: 1280, height: 800 });
    await open();
    for (const table of Object.values(tables)) {
      const { content, box } = await scrollOf(table);
      expect(content).toBeLessThanOrEqual(box);
    }
    await expect(tables.monthly.getByRole('columnheader').nth(1)).toHaveText('Net burn');
    await expect(tables.monthly.getByRole('columnheader').nth(2)).toHaveText('Savings rate');
    // Short month labels, the same as the chart's axis
    await expect(tables.monthly.locator(`[data-fire-month="${monthKey(-1)}"] th`)).toHaveText(
      monthName(monthKey(-1), 'short')
    );

    await page.setViewportSize({ width: 390, height: 844 });
    await open();
    const keyColumns: Array<[typeof tables.monthly, string[]]> = [
      [tables.monthly, ['Month', 'Net burn', 'Savings rate']],
      [tables.yearly, ['Age (year)', 'Portfolio']],
    ];
    for (const [table, names] of keyColumns) {
      await table.scrollIntoViewIfNeeded();
      for (const name of names) {
        const box = await table.getByRole('columnheader', { name, exact: true }).boundingBox();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(390);
      }
      // What does not fit scrolls sideways with a cue, and the first column stays put
      const { content, box } = await scrollOf(table);
      if (content > box) {
        const panel = table.locator('xpath=ancestor::*[@data-table-panel]');
        await expect(panel.locator('.scroll-hint-fade-right')).toHaveCSS('opacity', '1');
        const first = table.getByRole('rowheader').first();
        const before = await first.boundingBox();
        await table.evaluate((element) => {
          element.closest('[data-table-scroll]')!.scrollLeft = 200;
        });
        expect((await first.boundingBox())!.x).toBe(before!.x);
        await expect(first).toBeInViewport({ ratio: 1 });
        // The left cue shows now, and starts where the pinned column ends
        const cue = panel.locator('.scroll-hint-fade-left');
        await expect(cue).toHaveCSS('opacity', '1');
        const [cueBox, pinnedBox] = await Promise.all([cue.boundingBox(), first.boundingBox()]);
        expect(cueBox!.x).toBeGreaterThanOrEqual(pinnedBox!.x + pinnedBox!.width - 1);
      }
    }
    expect(await horizontalOverflow(page)).toBe(0);
  });

  test('a collapsed table is not a keyboard stop, and an open one is a named region', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/reports/fire');
    const focused = () =>
      page.evaluate(() => {
        const element = document.activeElement as HTMLElement;
        const box = element.getBoundingClientRect();
        return {
          scroller: element.matches('[data-table-scroll]'),
          label: element.getAttribute('aria-label') ?? element.innerText.trim().slice(0, 40),
          height: Math.round(box.height),
        };
      });

    for (const name of ['Year-by-year table', 'Monthly table']) {
      const toggle = page.getByRole('button', { name });
      for (const scroller of await page.locator('[data-table-scroll]').all()) {
        // Nothing to scroll and nothing to focus while collapsed
        expect(await scroller.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
        await expect(scroller).not.toHaveAttribute('tabindex');
      }
      await toggle.focus();
      await page.keyboard.press('Tab');
      const next = await focused();
      expect(next.scroller).toBe(false);
      expect(next.height).toBeGreaterThan(0);

      await toggle.focus();
      await page.keyboard.press('Enter');
      await page.keyboard.press('Tab');
      const region = await focused();
      expect(region.scroller).toBe(true);
      expect(region.height).toBeGreaterThan(0);
      expect(region.label.length).toBeGreaterThan(0);

      await toggle.focus();
      await page.keyboard.press('Enter');
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    }
  });

  test('the report is in the primary currency and offers no currency switch', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/reports/fire');
    const burn = page.locator('[data-kpi="monthly-burn"] [data-kpi-value]');
    const inPrimary = await burn.innerText();
    await expect(page.locator('[data-fire-currency-note]')).toContainText(
      "All figures are in IDR, the workspace's primary currency."
    );
    await expect(page.locator('[data-app-header] [data-currency-switcher]')).toHaveCount(0);

    await page.goto('/reports/fire?currency=USD');
    await expect(burn).toHaveText(inPrimary);
    await expect(page.locator('[data-fire-currency-note]')).toContainText('IDR');

    // The switch is still there on a page that uses it
    await page.goto('/reports');
    await expect(page.locator('[data-app-header] [data-currency-switcher]').first()).toBeAttached();
  });

  test('range presets and the custom range reload the report', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/reports/fire');
    const report = page.locator('[data-fire-report]');
    const defaultStart = await report.getAttribute('data-range-start');

    await page.getByRole('link', { name: 'Last 3 months' }).click();
    await expect(page).toHaveURL(/\/reports\/fire\?months=3$/);
    await expect(report).not.toHaveAttribute('data-range-start', defaultStart ?? '');
    await expect(page.getByRole('link', { name: 'Last 3 months' })).toHaveAttribute(
      'aria-current',
      'true'
    );

    await page.locator('[data-fire-range-custom]').click();
    const customRange = page.getByLabel('Custom range');
    await customRange.getByLabel('From').selectOption(monthKey(-2));
    await customRange.getByLabel('To', { exact: true }).selectOption(monthKey(-1));
    await page.getByRole('button', { name: 'Show range' }).click();
    await expect(report).toHaveAttribute('data-range-start', monthKey(-2));
    await expect(report).toHaveAttribute('data-range-end', monthKey(-1));

    await page.goto(`/reports/fire?start=${monthKey(-1)}&end=${monthKey(-3)}`);
    await expect(page.locator('[data-fire-range-rejected]')).toBeVisible();
    await expect(report).toHaveAttribute('data-range-start', defaultStart ?? '');
  });

  test('pass-through categories stay hidden until the switch is on', async ({ page }) => {
    const name = `E2E Client Trip ${randomUUID().slice(0, 8)}`;
    await page.goto('/reports/fire');
    const category = await postJson(page.request, '/api/categories', {
      name,
      type: 'expense',
      icon: 'tag',
      color: DEFAULT_CATEGORY_COLOR,
      intent: 'pass_through',
    });
    const wallet = await createAccountViaAPI(page.request, {
      name: `E2E Trip Wallet ${randomUUID().slice(0, 8)}`,
      type: 'cash',
      balance: 5_000_000,
    });
    await postJson(page.request, '/api/transactions', {
      type: 'expense',
      amount: '1800000',
      currency: 'IDR',
      category_id: category.id,
      account_id: wallet.id,
      transaction_date: `${monthKey(-1)}-10`,
      description: 'Trip paid back later',
    });

    await page.goto('/reports/fire');
    const panel = page.getByTestId('fire-categories');
    const row = panel.getByText(name);
    await expect(row).toBeHidden();
    await panel.getByRole('switch', { name: 'Show pass-through and forced savings' }).check();
    await expect(row).toBeVisible();
  });
});

test.describe('exchange rates', () => {
  test('a rate can be added and imported, then shows in the FIRE report', async ({ page }) => {
    const errors = watchConsole(page);
    const added = monthKey(-2);
    const imported = monthKey(-3);
    await page.goto('/settings/exchange-rates');

    await page.getByLabel('Month', { exact: true }).fill(added);
    await page.getByLabel('IDR for 1 USD').fill('17111.5');
    await expect(page.locator('[data-fx-rate-echo]')).toHaveText('1 USD = 17.111,5 IDR');
    await page.getByRole('button', { name: 'Save rate' }).click();
    await expect(page.locator(`[data-fx-row="${added}"] [data-fx-row-rate]`)).toHaveText(
      '17.111,5'
    );

    await page
      .getByLabel('Paste rows')
      .fill(`month,rate\n${imported},17222\n${added},17111.5\nnot-a-month,5\n${monthKey(-4)},abc`);
    await page.getByRole('button', { name: 'Preview' }).click();
    const preview = page.getByTestId('fx-preview-table');
    await expect(page.locator('[data-fx-preview-summary]')).toHaveText(
      '2 rates ready to import. 2 rows with errors will be skipped.'
    );
    await expect(
      preview.getByRole('row', { name: new RegExp(monthName(imported, 'short')) })
    ).toContainText(/New month|Replaces/);
    await expect(
      preview.getByRole('row', { name: new RegExp(monthName(added, 'short')) })
    ).toContainText('Same as stored');
    await expect(preview.locator('[data-fx-preview-error]')).toHaveCount(2);
    await expect(preview).toContainText('Skipped: Month must look like 2026-01.');

    await page.getByRole('button', { name: 'Import 2 rates' }).click();
    await expect(page.locator(`[data-fx-row="${imported}"] [data-fx-row-rate]`)).toHaveText(
      '17.222'
    );

    await page.goto('/reports/fire');
    const cashflow = page.getByTestId('fire-cashflow');
    await cashflow.getByRole('button', { name: 'Monthly table' }).click();
    await expect(cashflow.locator(`[data-fire-month="${added}"] [data-fire-fx-rate]`)).toHaveText(
      '17.111,5'
    );
    await expect(
      cashflow.locator(`[data-fire-month="${imported}"] [data-fire-fx-rate]`)
    ).toHaveText('17.222');

    // Delete what this test stored, so the seeded rates stay as they were for other specs
    await page.goto('/settings/exchange-rates');
    await page.getByRole('button', { name: `Delete the rate for ${monthName(imported)}` }).click();
    await page.getByTestId('fx-delete-confirm').click();
    await expect(page.locator(`[data-fx-row="${imported}"]`)).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('a new workspace sees honest empty states and can add the missing rate from the report', async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({
      baseURL,
      storageState: undefined,
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    const errors = watchConsole(page);
    try {
      await registerUserViaAPI(page.request, {
        email: `fire-${randomUUID()}@example.com`,
        password: 'TestPassword123!',
        name: 'Fire Test User',
      });
      await page.goto('/onboarding');
      const settings = await page.request.put(`${E2E_BASE_URL}/api/workspace/settings`, {
        headers: await csrfHeaders(page.request),
        data: { currency: 'IDR', secondaryCurrency: 'USD', monthlyIncome: { IDR: '1000000' } },
      });
      expect(settings.ok()).toBe(true);
      const category = await createCategoryViaAPI(page.request, {
        name: 'Test Expenses',
        type: 'expense',
      });
      await createAccountViaAPI(page.request, {
        name: 'Test Wallet',
        type: 'cash',
        balance: 100000,
      });
      await createAccountViaAPI(page.request, {
        name: 'Test Dollars',
        type: 'bank_account',
        balance: 250,
        currency: 'USD',
      });
      await setBudgetViaAPI(page.request, category.id, 50000);
      await postJson(page.request, '/api/onboarding/skip-first-expense', undefined);

      await page.goto('/reports/fire');
      const report = page.locator('[data-fire-report]');
      await expect(report.locator('[data-fire-missing-fx]')).toContainText(
        'USD amounts are left out of every total'
      );
      await expect(report.locator('[data-kpi="savings-rate"]')).toContainText('Not available');
      await expect(report.locator('[data-kpi="monthly-burn"] [data-kpi-note]')).toHaveText(
        'No records in this range'
      );
      await expect(report.locator('[data-fire-sim-empty]')).toBeVisible();
      await expect(report.locator('[data-fire-cashflow-empty]')).toBeVisible();
      await expect(report.locator('[data-fire-installments-empty]')).toBeVisible();
      await expect(report.locator('[data-fire-funds-empty]')).toBeVisible();
      expect(await horizontalOverflow(page)).toBe(0);

      await report.getByRole('link', { name: 'Add exchange rates' }).click();
      await expect(page).toHaveURL(/\/settings\/exchange-rates$/);
      await expect(page.locator('[data-fx-empty]')).toBeVisible();
      await page.getByLabel('IDR for 1 USD').fill('16000');
      await page.getByRole('button', { name: 'Save rate' }).click();
      await expect(page.locator('[data-fx-list] [data-fx-row-rate]')).toHaveText('16.000');

      await page.goto('/reports/fire');
      await expect(report.locator('[data-fire-missing-fx]')).toHaveCount(0);
      await expect(report.getByTestId('fire-allocation')).toContainText('$250 held');
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });
});

test.describe('large amounts', () => {
  for (const viewport of VIEWPORTS) {
    test(`twelve-digit amounts stay on one line at ${viewport.width}x${viewport.height}`, async ({
      browser,
      baseURL,
    }) => {
      const context = await browser.newContext({ baseURL, storageState: undefined, viewport });
      const page = await context.newPage();
      const errors = watchConsole(page);
      const request = page.request;
      const lastMonth = monthKey(-1);
      try {
        await registerUserViaAPI(request, {
          email: `fire-large-${randomUUID()}@example.com`,
          password: 'TestPassword123!',
          name: 'Fire Large User',
        });
        await page.goto('/onboarding');
        const settings = await request.put(`${E2E_BASE_URL}/api/workspace/settings`, {
          headers: await csrfHeaders(request),
          data: { currency: 'IDR', secondaryCurrency: 'USD', monthlyIncome: { IDR: '1000000' } },
        });
        expect(settings.ok()).toBe(true);
        await postJson(request, '/api/exchange-rates', {
          rates: [{ base_currency: 'USD', quote_currency: 'IDR', month: lastMonth, rate: '16000' }],
        });

        const category = (name: string, type: 'income' | 'expense', intent?: string) =>
          postJson(request, '/api/categories', {
            name,
            type,
            icon: 'tag',
            color: DEFAULT_CATEGORY_COLOR,
            ...(intent ? { intent } : {}),
          });
        const salary = await category('Large Salary', 'income');
        const rent = await category('Large Rent', 'expense', 'fixed_obligation');
        const food = await category('Large Food', 'expense');
        const travel = await category('Large Work Travel', 'expense', 'pass_through');

        const vault = await createAccountViaAPI(request, {
          name: 'Large Vault',
          type: 'cash',
          balance: 345_678_901_234,
        });
        await createAccountViaAPI(request, {
          name: 'Large Shares',
          type: 'stock',
          balance: 234_567_890_123,
        });
        await createAccountViaAPI(request, {
          name: 'Large Dollars',
          type: 'bank_account',
          balance: 7_654_321,
          currency: 'USD',
        });
        const jar = await createAccountViaAPI(request, {
          name: 'Large Old Jar',
          type: 'cash',
          balance: 111_222_333_444,
        });
        makeAccountStale(jar.id);

        const entries = [
          { type: 'income', amount: 456_789_012_345, categoryId: salary.id },
          { type: 'expense', amount: 123_456_789_012, categoryId: rent.id },
          { type: 'expense', amount: 111_111_111_111, categoryId: food.id },
          { type: 'expense', amount: 100_200_300_400, categoryId: travel.id },
        ] as const;
        for (const entry of entries) {
          await createTransactionViaAPI(request, {
            ...entry,
            accountId: vault.id,
            date: `${lastMonth}-15`,
          });
        }
        await postJson(request, '/api/recurring', {
          name: 'Large Installment',
          type: 'expense',
          amount: '100200300400',
          currency: 'IDR',
          category_id: rent.id,
          account_id: vault.id,
          frequency: 'monthly',
          day_of_month: 5,
          start_date: `${monthKey(1)}-05`,
          total_occurrences: 10,
          is_installment: true,
        });
        await postJson(request, '/api/sinking-funds', {
          name: 'Large Fund',
          target_amount: '900800700600',
          monthly_allocation: '100200300400',
          currency: 'IDR',
          start_month: lastMonth,
        });
        await setBudgetViaAPI(request, food.id, 50000);
        await postJson(request, '/api/onboarding/skip-first-expense', undefined);

        await page.goto('/reports/fire');
        const report = page.locator('[data-fire-report]');
        await report.locator('[data-fire-stale] summary').click();
        await report.locator('[data-show-outside-burn]').check();
        for (const table of ['fire-sim-table', 'fire-compare-table', 'fire-cashflow-table']) {
          await report.locator(`[aria-controls="${table}"]`).click();
          await expect(page.locator(`#${table}`)).toBeVisible();
        }

        const { broken, large } = await amountLayout(page);
        expect(broken).toEqual([]);
        for (const panel of [
          'monthly-burn',
          'net-worth',
          'fire-simulator',
          'fire-sim-table',
          'fire-compare',
          'fire-compare-table',
          'fire-cashflow-table',
          'fire-categories',
          'fire-installments',
          'fire-allocation',
          'fire-sinking-funds',
          'stale',
        ]) {
          expect(large[panel] ?? 0, `twelve-digit amounts in ${panel}`).toBeGreaterThan(0);
        }
        expect(await horizontalOverflow(page)).toBe(0);
        expect(errors).toEqual([]);
      } finally {
        await context.close();
      }
    });
  }
});
