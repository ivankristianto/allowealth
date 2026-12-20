import type { Page } from '@playwright/test';
import { expect, test as base } from './test.fixture';
import { createAccountViaAPI, csrfHeaders, generateTestId } from '../helpers';
import type { ScheduleYearResponse } from '../../src/lib/contracts/schedule';

// Next year is always open (nothing is recorded in it), so every cell shows the schedule
const YEAR = new Date().getUTCFullYear() + 1;
const APRIL = `${YEAR}-04`;
const SIZES = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 800 },
] as const;

interface Holding {
  id: string;
  name: string;
}

const test = base.extend<{ holding: Holding }>({
  holding: async ({ page }, use) => {
    await page.goto('/schedule');
    const headers = await csrfHeaders(page.request);
    const name = `Schedule bond ${generateTestId()}`;
    const { id } = await createAccountViaAPI(page.request, {
      name,
      type: 'bond',
      balance: 500000000,
    });
    const saved = await page.request.put(`/api/accounts/${id}/schedule`, {
      headers,
      data: {
        instrument_group: 'government_bond',
        // Ten-digit coupons: the widest figures the grid has to hold on one line
        principal: '50000000000',
        coupon_rate_pct: '6.6',
        frequency: 'semiannual',
        first_payment_date: `${YEAR}-04-15`,
        purchase_date: `${YEAR - 1}-11-10`,
        maturity_date: `${YEAR + 4}-10-15`,
      },
    });
    expect(saved.ok()).toBe(true);
    try {
      await use({ id, name });
    } finally {
      await page.request.delete(`/api/accounts/${id}/schedule`, { headers });
      await page.request.post(`/api/accounts/${id}/balance`, { headers, data: { balance: '0' } });
      const removed = await page.request.delete(`/api/accounts/${id}`, { headers });
      expect(removed.ok()).toBe(true);
    }
  },
});

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(String(error)));
  return errors;
}

const digits = (text: string | null) => Number((text ?? '').replace(/\D/g, ''));

for (const size of SIZES) {
  test(`Schedule pages render at ${size.width}x${size.height} with no console errors`, async ({
    page,
    holding,
  }, testInfo) => {
    const errors = collectErrors(page);
    await page.setViewportSize({ width: size.width, height: size.height });

    await page.goto(`/schedule?year=${YEAR}&m=${APRIL}`);
    await expect(page.getByTestId('schedule-page')).toBeVisible();
    const grid = page.getByTestId('schedule-grid');
    const monthView = page.getByTestId('schedule-month-view');
    if (size.name === 'desktop') {
      await expect(grid).toBeVisible();
      await expect(monthView).toBeHidden();
      await expect(grid.locator(`[data-schedule-row="${holding.id}"]`)).toContainText(holding.name);
    } else {
      await expect(monthView).toBeVisible();
      await expect(grid).toBeHidden();
      await expect(page.getByTestId('schedule-month-heading')).toHaveText(`April ${YEAR}`);
      await expect(monthView).toContainText(holding.name);
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    ).toBeLessThanOrEqual(0);
    await page.screenshot({ path: testInfo.outputPath(`schedule-income-${size.name}.png`) });

    await page.getByTestId('schedule-tab-expenses').click();
    await expect(page.getByTestId('schedule-expenses-page')).toBeVisible();
    await expect(page.getByTestId('schedule-year')).toHaveText(String(YEAR));
    await page.screenshot({ path: testInfo.outputPath(`schedule-expenses-${size.name}.png`) });

    expect(errors).toEqual([]);
  });
}

for (const size of SIZES) {
  test(`Exact amounts are the default and fit on one line at ${size.width}x${size.height}`, async ({
    page,
    holding,
  }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.goto(`/schedule?year=${YEAR}&m=${APRIL}`);

    const summary = page.getByTestId('schedule-summary');
    await expect(summary).toBeVisible();
    await expect(summary).toContainText(`Expected ${YEAR}`);
    await expect(summary).toContainText('Still expected');

    if (size.name === 'desktop') {
      const table = page.locator('[data-schedule-table]');
      await expect(table).toHaveAttribute('data-amounts', 'exact');
      const cell = table.locator(
        `[data-schedule-cell][data-account-id="${holding.id}"][data-month="${APRIL}"]`
      );
      await expect(cell).toHaveText('1.650.000.000');

      // The year total stays pinned inside the card while the months scroll under it
      const scroller = page.locator('[data-schedule-scroll]');
      const total = page.locator('[data-year-total]');
      const [frame, pinned] = [await scroller.boundingBox(), await total.boundingBox()];
      expect(pinned!.x + pinned!.width).toBeLessThanOrEqual(frame!.x + frame!.width + 1);
      expect(pinned!.y + pinned!.height).toBeLessThanOrEqual(frame!.y + frame!.height + 1);
    } else {
      await expect(page.getByTestId('schedule-month-view')).toContainText('Rp1.650.000.000');
    }

    // One line each, and inside the cell that holds it
    const broken = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>('[data-amount], [data-summary-value]'))
        .filter((element) => element.offsetParent !== null && element.textContent?.trim())
        .filter((element) => {
          const box = element.getBoundingClientRect();
          const cell = element.closest('td, th, dd, li, div')!.getBoundingClientRect();
          return (
            element.getClientRects().length > 1 ||
            box.left < cell.left - 1 ||
            box.right > cell.right + 1
          );
        })
        .map((element) => element.textContent?.trim())
    );
    expect(broken).toEqual([]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    ).toBeLessThanOrEqual(0);
  });
}

test('A payment scheduled this month shows its estimated date at every size', async ({
  page,
  holding,
}) => {
  const now = new Date();
  const month = now.toISOString().slice(0, 7);
  const monthName = now.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
  const headers = await csrfHeaders(page.request);
  // Monthly on the 28th, bought last year: the current month is open, so it shows the schedule
  const saved = await page.request.put(`/api/accounts/${holding.id}/schedule`, {
    headers,
    data: {
      instrument_group: 'government_bond',
      principal: '50000000000',
      coupon_rate_pct: '6.6',
      frequency: 'monthly',
      first_payment_date: `${now.getUTCFullYear() - 1}-12-28`,
      purchase_date: `${now.getUTCFullYear() - 1}-11-10`,
      maturity_date: `${YEAR + 4}-10-28`,
    },
  });
  expect(saved.ok()).toBe(true);
  const cell = `[data-schedule-cell][data-account-id="${holding.id}"][data-month="${month}"]`;

  for (const width of [1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const amounts of ['exact', 'thousands']) {
      await page.goto(`/schedule?amounts=${amounts}`);
      const date = page.locator(`${cell}:visible [data-estimated-date]`);
      await expect(date).toHaveText(`28 ${monthName}`);
      await expect(page.locator(`${cell}:visible`)).toHaveAccessibleName(/estimated 28 /);
      const row = await page.locator(`[data-schedule-row="${holding.id}"]`).boundingBox();
      expect(row!.height).toBeLessThanOrEqual(48);
      const [box, frame] = [
        await date.boundingBox(),
        await page.locator(`${cell}:visible`).boundingBox(),
      ];
      expect(box!.x).toBeGreaterThanOrEqual(frame!.x - 1);
      expect(box!.x + box!.width).toBeLessThanOrEqual(frame!.x + frame!.width + 1);
    }
  }
  await page.goto('/schedule?amounts=exact');
  await page.locator(`[data-schedule-row="${holding.id}"] [data-holding-facts-open]`).click();
  await expect(page.locator(`#holding-facts-${holding.id}`)).toContainText(
    'day 28, from the schedule terms'
  );

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/schedule?m=${month}`);
  await expect(page.locator(`${cell}:visible [data-estimated-date="${month}-28"]`)).toContainText(
    `est. 28 ${monthName}`
  );
});

test('On a wide desktop the grid uses the content width, and groups carry a category marker', async ({
  page,
  holding,
}) => {
  await page.setViewportSize({ width: 1680, height: 1000 });
  for (const amounts of ['thousands', 'exact']) {
    await page.goto(`/schedule?year=${YEAR}&amounts=${amounts}`);
    await expect(page.locator(`[data-schedule-row="${holding.id}"]`)).toBeVisible();
    const layout = await page.evaluate(() => {
      const main = document.querySelector('#main-content')!;
      const gutter = Number.parseFloat(getComputedStyle(main).paddingLeft);
      const content = main.getBoundingClientRect();
      const boxes = ['schedule-grid', 'schedule-summary', 'schedule-controls'].map((id) =>
        document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect()
      );
      return {
        gutter,
        margins: boxes.flatMap((box) => [box.left - content.left, content.right - box.right]),
      };
    });
    expect(Math.max(...layout.margins)).toBeLessThanOrEqual(layout.gutter + 1);
  }

  const mark = page
    .getByTestId('schedule-group-government_bond')
    .locator('[data-category-mark]')
    .first();
  await expect(mark).toBeVisible();
  const [markColour, textColour] = await mark.evaluate((element) => [
    getComputedStyle(element).backgroundColor,
    getComputedStyle(element.parentElement!).color,
  ]);
  expect(markColour).not.toBe(textColour);
  expect(markColour).not.toBe('rgba(0, 0, 0, 0)');

  // The whole row carries a faint tint of its category; the group header is a step stronger
  const backgrounds = await page.evaluate((id) => {
    const colour = (element: Element | null) => getComputedStyle(element!).backgroundColor;
    const row = document.querySelector(`[data-schedule-row="${id}"]`)!;
    const header = row.closest('tbody')!.querySelector('tr')!;
    return {
      surface: colour(document.querySelector('[data-testid="schedule-grid"]')),
      rowCells: [...new Set(Array.from(row.children).map(colour))],
      headerCells: [...new Set(Array.from(header.children).map(colour))],
    };
  }, holding.id);
  expect(backgrounds.rowCells).toHaveLength(1);
  expect(backgrounds.headerCells).toHaveLength(1);
  expect(backgrounds.rowCells[0]).not.toBe(backgrounds.surface);
  expect(backgrounds.headerCells[0]).not.toBe(backgrounds.rowCells[0]);
});

test('In thousands the twelve months share the width, with no blank band before the total', async ({
  page,
  holding,
}) => {
  // Ordinary amounts: the ten-digit fixture is allowed to widen the columns until they scroll
  const saved = await page.request.put(`/api/accounts/${holding.id}/schedule`, {
    headers: await csrfHeaders(page.request),
    data: {
      instrument_group: 'government_bond',
      principal: '500000000',
      coupon_rate_pct: '6.6',
      frequency: 'semiannual',
      first_payment_date: `${YEAR}-04-15`,
      purchase_date: `${YEAR - 1}-11-10`,
      maturity_date: `${YEAR + 4}-10-15`,
    },
  });
  expect(saved.ok()).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/schedule?year=${YEAR}&amounts=thousands`);
  await expect(page.locator(`[data-schedule-row="${holding.id}"]`)).toBeVisible();

  const layout = await page.evaluate(() => {
    const scroller = document.querySelector<HTMLElement>('[data-schedule-scroll]')!;
    const header = Array.from(
      document.querySelectorAll<HTMLElement>('[data-schedule-table] thead tr:last-child th')
    ).map((cell) => cell.getBoundingClientRect());
    const months = header.slice(1, 13);
    const rows = Array.from(
      document.querySelectorAll<HTMLElement>('[data-schedule-table] tr[data-schedule-row]')
    ).map((row) => row.getBoundingClientRect().height);
    return {
      monthWidths: months.map((month) => Math.round(month.width)),
      gapBeforeTotal: header[13]!.left - months[11]!.right,
      sidewaysScroll: scroller.scrollWidth - scroller.clientWidth,
      tallestRow: Math.max(...rows),
    };
  });
  await page.goto(`/schedule?year=${YEAR}&amounts=exact`);

  const narrowest = Math.min(...layout.monthWidths);
  expect(layout.gapBeforeTotal).toBeLessThanOrEqual(narrowest);
  expect(Math.max(...layout.monthWidths) - narrowest).toBeLessThanOrEqual(1);
  expect(layout.sidewaysScroll).toBeLessThanOrEqual(0);
  expect(layout.tallestRow).toBeLessThanOrEqual(48);
});

test('Thousands is remembered, and a holding shows its terms from the keyboard', async ({
  page,
  holding,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/schedule?year=${YEAR}`);
  const table = page.locator('[data-schedule-table]');

  await page.getByTestId('schedule-amounts-thousands').click();
  await expect(table).toHaveAttribute('data-amounts', 'thousands');
  await page.goto(`/schedule?year=${YEAR}`);
  await expect(table).toHaveAttribute('data-amounts', 'thousands');
  await page.getByTestId('schedule-amounts-exact').click();
  await expect(table).toHaveAttribute('data-amounts', 'exact');

  const name = page.locator(`[data-schedule-row="${holding.id}"] [data-holding-facts-open]`);
  await name.focus();
  await page.keyboard.press('Enter');
  const facts = page.locator(`#holding-facts-${holding.id}`);
  await expect(facts).toBeVisible();
  await expect(facts).toContainText('Principal');
  await expect(facts).toContainText('Rp50.000.000.000');
  await page.keyboard.press('Escape');
  await expect(facts).toBeHidden();

  const toggle = page.locator('[data-schedule-group-toggle="government_bond"]');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator(`[data-schedule-row="${holding.id}"]`)).toBeHidden();
  await toggle.click();
  await expect(page.locator(`[data-schedule-row="${holding.id}"]`)).toBeVisible();
});

test('An override changes the cell and the totals, and reset restores them', async ({
  page,
  holding,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/schedule?year=${YEAR}`);

  const cell = page.locator(
    `[data-schedule-cell][data-account-id="${holding.id}"][data-month="${APRIL}"]:visible`
  );
  const monthTotal = page.locator(`[data-month-total="${APRIL}"]`);
  const yearTotal = page.locator('[data-year-total]');
  await expect(cell).toHaveAttribute('data-basis', 'scheduled');
  expect(digits(await cell.textContent())).toBe(1650000000);
  const monthBefore = digits(await monthTotal.textContent());
  const yearBefore = digits(await yearTotal.textContent());

  await cell.click();
  const dialog = page.getByTestId('schedule-cell-modal');
  await expect(dialog.getByTestId('cell-editor-amount')).toHaveText('Rp1.650.000.000');
  await dialog.getByTestId('cell-editor-input').fill('1700000000');
  await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().includes(`/schedule/overrides/${APRIL}`) &&
        response.request().method() === 'PUT'
    ),
    dialog.getByTestId('cell-editor-save').click(),
  ]);

  await expect(cell).toHaveAttribute('data-basis', 'override');
  await expect.poll(async () => digits(await cell.textContent())).toBe(1700000000);
  expect(digits(await monthTotal.textContent())).toBe(monthBefore + 50000000);
  expect(digits(await yearTotal.textContent())).toBe(yearBefore + 50000000);

  await cell.click();
  await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().includes(`/schedule/overrides/${APRIL}`) &&
        response.request().method() === 'DELETE'
    ),
    dialog.getByTestId('cell-editor-reset').click(),
  ]);
  await expect(cell).toHaveAttribute('data-basis', 'scheduled');
  await expect.poll(async () => digits(await yearTotal.textContent())).toBe(yearBefore);
});

test('The year and owner controls change what the grid shows', async ({ page, holding }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/schedule?year=${YEAR}`);
  const row = page.locator(`[data-schedule-row="${holding.id}"]`);
  await expect(row).toBeVisible();

  // Two years back the holding was not bought yet, so it is not listed
  await page.getByTestId('schedule-year-prev').click();
  await expect(page.getByTestId('schedule-year')).toHaveText(String(YEAR - 1));
  await page.getByTestId('schedule-year-prev').click();
  await expect(page.getByTestId('schedule-year')).toHaveText(String(YEAR - 2));
  await expect(page).toHaveURL(new RegExp(`year=${YEAR - 2}`));
  await expect(row).toHaveCount(0);

  await page.goto(`/schedule?year=${YEAR}`);
  const response = await page.request.get(`/api/schedule?year=${YEAR}`);
  const { data } = (await response.json()) as { data: ScheduleYearResponse };
  const ownerId = data.holdings.find((entry) => entry.account_id === holding.id)!.owner_id;
  const other = data.owners.find((owner) => owner.id !== ownerId);
  test.skip(!other, 'The workspace has one member, so there is no owner filter');

  await page.locator(`[data-testid="schedule-owner"][data-owner="${other!.id}"]`).click();
  await expect(page).toHaveURL(new RegExp(`owner=${other!.id}`));
  await expect(row).toHaveCount(0);
  await page.locator(`[data-testid="schedule-owner"][data-owner="${ownerId}"]`).click();
  await expect(row).toBeVisible();
  await page.locator('[data-testid="schedule-owner"][data-owner="all"]').click();
  await expect(page).not.toHaveURL(/owner=/);
  await expect(row).toBeVisible();
});
