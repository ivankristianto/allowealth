import type { Locator, Page } from '@playwright/test';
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

const openEdit = (dialog: Locator) =>
  dialog.getByTestId('cell-editor-edit').locator('summary').click();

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

      const scroller = page.locator('[data-schedule-scroll]');
      const total = page.locator('[data-year-total]');
      const [frame, pinned] = [await scroller.boundingBox(), await total.boundingBox()];
      expect(pinned!.x + pinned!.width).toBeLessThanOrEqual(frame!.x + frame!.width + 1);
      expect(pinned!.y + pinned!.height).toBeLessThanOrEqual(frame!.y + frame!.height + 1);
    } else {
      await expect(page.getByTestId('schedule-month-view')).toContainText('Rp1.650.000.000');
    }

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
      await expect(date).toHaveText(`~28 ${monthName}`);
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
  await expect(page.locator(`#holding-facts-${holding.id}`)).toContainText('Around day 28');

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
  await expect(facts).toContainText('Rp50.000.000.000');
  await expect(facts.locator('[data-holding-value="rate"]')).toContainText('6.6%');
  await page.keyboard.press('Escape');
  await expect(facts).toBeHidden();

  const toggle = page.locator('[data-schedule-group-toggle="government_bond"]');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator(`[data-schedule-row="${holding.id}"]`)).toBeHidden();
  await toggle.click();
  await expect(page.locator(`[data-schedule-row="${holding.id}"]`)).toBeVisible();
});

test('A group collapses and the month sheet moves one month after visiting both tabs', async ({
  page,
  holding,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/schedule?year=${YEAR}`);
  await page.getByTestId('schedule-tab-expenses').click();
  await expect(page.getByTestId('schedule-expenses-page')).toBeVisible();
  await page.getByTestId('schedule-tab-income').click();

  const toggle = page.locator('[data-schedule-group-toggle="government_bond"]');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator(`[data-schedule-row="${holding.id}"]`)).toBeHidden();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('[data-ribbon-index="3"]').click();
  const sheet = page.locator('#schedule-month-sheet');
  await sheet.locator('[data-month-sheet-step="1"]').click();
  await expect(sheet.locator('[data-month-sheet-title]')).toHaveText(`May ${YEAR}`);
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
  const grid = page.locator('[data-schedule-scroll]');
  const scrollLeft = () => grid.evaluate((element) => element.scrollLeft);
  await grid.evaluate((element) => (element.scrollLeft = 160));
  const leftBefore = await scrollLeft();
  expect(leftBefore).toBeGreaterThan(0);

  await cell.click();
  const dialog = page.getByTestId('schedule-cell-modal');
  await expect(dialog.getByTestId('cell-editor-amount')).toHaveText('Rp1.650.000.000');
  await openEdit(dialog);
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
  await expect(cell).toBeFocused();
  expect(await scrollLeft()).toBe(leftBefore);
  expect(digits(await monthTotal.textContent())).toBe(monthBefore + 50000000);
  expect(digits(await yearTotal.textContent())).toBe(yearBefore + 50000000);

  const may = page.locator(
    `[data-schedule-cell][data-account-id="${holding.id}"][data-month="${YEAR}-05"]:visible`
  );
  await may.click();
  await dialog.locator(`[data-holding-month][data-month="${APRIL}"]`).click();
  await expect(dialog.getByTestId('cell-editor-amount')).toHaveText('Rp1.700.000.000');
  await openEdit(dialog);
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
  await expect(may).toBeFocused();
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

test('An invalid amount keeps the month dialog open with the error and what was typed', async ({
  page,
  holding,
}) => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/schedule?year=${YEAR}`);
  const posts: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/schedule') {
      posts.push(request.url());
    }
  });

  await page
    .locator(`[data-schedule-cell][data-account-id="${holding.id}"][data-month="${APRIL}"]:visible`)
    .click();
  const dialog = page.getByTestId('schedule-cell-modal');
  await openEdit(dialog);
  const input = dialog.getByTestId('cell-editor-input');
  const error = dialog.getByTestId('cell-editor-error');

  // Rejected in the browser: nothing typed
  await dialog.getByTestId('cell-editor-save').click();
  await expect(error).toHaveText('Type an amount.');
  await expect(dialog).toBeVisible();
  // The click left the Save button; focus must come back to the field at fault
  await expect(input).toBeFocused();
  await expect(input).toHaveAttribute('aria-invalid', 'true');

  const sixteenDigitsTheApiRefuses = '1234567890123456';
  await input.fill(sixteenDigitsTheApiRefuses);
  await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().includes(`/schedule/overrides/${APRIL}`) && response.status() === 400
    ),
    dialog.getByTestId('cell-editor-save').click(),
  ]);
  await expect(error).toBeVisible();
  await expect(error).not.toHaveText('');
  await expect(dialog).toBeVisible();
  await expect(input).toHaveValue('1.234.567.890.123.456');
  await expect(input).toBeFocused();
  await expect(dialog.getByTestId('cell-editor-save')).toBeEnabled();
  // The client router must not have submitted the form as a page navigation
  expect(posts).toEqual([]);
  // The only console line allowed is the browser's own note about the 400
  expect(errors.filter((line) => !line.includes('400'))).toEqual([]);
});

test('A rejected holding form stays open with its message and the typed terms', async ({
  page,
  holding,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/schedule?year=${YEAR}`);
  const posts: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/schedule') {
      posts.push(request.url());
    }
  });
  const modal = page.locator('#schedule-terms-modal');
  const error = modal.locator('[data-terms-error]');

  await page.getByTestId('schedule-add').click();
  await expect(modal).toBeVisible();
  await modal.locator('[name="principal"]').fill('123456789');
  await modal.locator('button[type="submit"]').click();
  await expect(error).toBeVisible();
  await expect(modal).toBeVisible();
  await expect(modal.locator('[name="principal"]')).toHaveValue(/^123[.,]456[.,]789$/);
  await expect(modal.locator('[name="purchase_date"]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();

  // An existing holding the server rejects: a repeating payment with no first payment date
  await page.locator(`[data-schedule-row="${holding.id}"] [data-holding-facts-open]`).click();
  await page.locator(`#holding-facts-${holding.id} [data-schedule-edit]`).click();
  await expect(modal).toBeVisible();
  await modal.locator('[name="principal"]').fill('987654321');
  await modal.locator('[name="first_payment_date"]').fill('');
  await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().includes(`/api/accounts/${holding.id}/schedule`) && response.status() === 400
    ),
    modal.locator('button[type="submit"]').click(),
  ]);
  await expect(error).toBeVisible();
  await expect(error).not.toHaveText('');
  await expect(modal).toBeVisible();
  await expect(modal.locator('[name="principal"]')).toHaveValue('987.654.321');
  // The server does not say which field, so focus lands on the message
  await expect(error).toBeFocused();
  expect(posts).toEqual([]);
});

test('Collapsing a group never strands the grid tab stop', async ({ page, holding }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/schedule?year=${YEAR}`);
  await expect(page.locator(`[data-schedule-row="${holding.id}"]`)).toBeVisible();

  const stops = () =>
    page.evaluate(() => {
      const cells = Array.from(
        document.querySelectorAll<HTMLElement>('[data-schedule-table] [data-schedule-cell]')
      );
      const showing = cells.filter((cell) => !cell.closest('tr')!.hidden);
      return {
        showing: showing.length,
        stops: cells.filter((cell) => cell.tabIndex === 0).length,
        showingStops: showing.filter((cell) => cell.tabIndex === 0).length,
      };
    });
  expect(await stops()).toMatchObject({ stops: 1, showingStops: 1 });

  // Collapse every group that holds the tab stop in turn; a showing cell must take it over
  const toggles = page.locator('[data-schedule-group-toggle]');
  const count = await toggles.count();
  for (let index = 0; index < count - 1; index += 1) {
    await toggles.nth(index).click();
    const state = await stops();
    expect(state.showing).toBeGreaterThan(0);
    expect(state).toMatchObject({ stops: 1, showingStops: 1 });
  }
  await page.locator('[data-schedule-table] [data-schedule-cell][tabindex="0"]').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('schedule-cell-modal')).toBeVisible();
  await page.keyboard.press('Escape');

  for (let index = 0; index < count; index += 1) {
    if ((await toggles.nth(index).getAttribute('aria-expanded')) === 'false') {
      await toggles.nth(index).click();
    }
  }
  expect(await stops()).toMatchObject({ stops: 1, showingStops: 1 });
  await expect(toggles.first()).toHaveAttribute('aria-controls', /schedule-row-/);
});

test('Twelve-digit figures stay inside their cells in both formats at every desktop width', async ({
  page,
  holding,
}) => {
  // 5 trillion at 6.6% pays 165,000,000,000 every half year: twelve digits exact, eleven in thousands
  const saved = await page.request.put(`/api/accounts/${holding.id}/schedule`, {
    headers: await csrfHeaders(page.request),
    data: {
      instrument_group: 'government_bond',
      principal: '5000000000000',
      coupon_rate_pct: '6.6',
      frequency: 'semiannual',
      first_payment_date: `${YEAR}-04-15`,
      purchase_date: `${YEAR - 1}-11-10`,
      maturity_date: `${YEAR + 4}-10-15`,
    },
  });
  expect(saved.ok()).toBe(true);

  for (const width of [1280, 1440, 1680, 1920]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const amounts of ['thousands', 'exact']) {
      await page.goto(`/schedule?year=${YEAR}&amounts=${amounts}`);
      await expect(page.locator(`[data-schedule-row="${holding.id}"]`)).toBeVisible();
      const outside = await page.evaluate(() => {
        const table = document.querySelector<HTMLElement>('[data-schedule-table]')!;
        const texts = Array.from(table.querySelectorAll<HTMLElement>('td')).flatMap((cell) => {
          const box = cell.getBoundingClientRect();
          return Array.from(cell.querySelectorAll<HTMLElement>('[data-amount]')).flatMap(
            (amount) => {
              // Measure the text itself, not its element box
              const range = document.createRange();
              range.selectNodeContents(amount);
              const text = range.getBoundingClientRect();
              const over = Math.max(box.left - text.left, text.right - box.right);
              return text.width > 0 && over > 0.5
                ? [`${amount.textContent?.trim()} by ${over.toFixed(1)}px`]
                : [];
            }
          );
        });
        return [...new Set(texts)];
      });
      expect(outside, `${amounts} at ${width}`).toEqual([]);
    }
  }
});

/** Elements on the page that scroll vertically by themselves, apart from the page scroller. */
function innerVerticalScrollers(page: Page, scope: string): Promise<string[]> {
  return page.evaluate((selector) => {
    const root = document.querySelector(selector);
    if (!root) return ['missing scope'];
    return [root, ...root.querySelectorAll('*')]
      .filter((element) => {
        const { overflowY } = getComputedStyle(element);
        return /auto|scroll/.test(overflowY) && element.scrollHeight > element.clientHeight + 1;
      })
      .map((element) => element.getAttribute('data-testid') ?? element.tagName.toLowerCase());
  }, scope);
}

test('With a full year of holdings the page is the only vertical scroll, the names and header stay pinned, and a sideways control stays in view', async ({
  page,
  holding,
}) => {
  test.setTimeout(90_000);
  const headers = await csrfHeaders(page.request);
  // A real household holds about two dozen scheduled holdings
  const extra: string[] = [];
  for (let index = 0; index < 24; index += 1) {
    const { id } = await createAccountViaAPI(page.request, {
      name: `Schedule ladder ${index} ${generateTestId()}`,
      type: 'bond',
      balance: 100000000,
    });
    extra.push(id);
    const saved = await page.request.put(`/api/accounts/${id}/schedule`, {
      headers,
      data: {
        instrument_group: index % 2 ? 'corporate_bond' : 'government_bond',
        principal: '100000000',
        coupon_rate_pct: '6.25',
        frequency: 'quarterly',
        first_payment_date: `${YEAR}-0${(index % 3) + 1}-10`,
        purchase_date: `${YEAR - 1}-06-01`,
        maturity_date: `${YEAR + 3}-06-10`,
      },
    });
    expect(saved.ok()).toBe(true);
  }

  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/schedule?year=${YEAR}&amounts=exact`);
    await expect(page.locator(`[data-schedule-row="${holding.id}"]`)).toBeVisible();

    expect(await innerVerticalScrollers(page, '#main-content')).toEqual([]);
    // From lg the app's content column is the page scroller
    const pageScroll = page.locator('[data-scroll-container]');
    expect(
      await pageScroll.evaluate((element) => element.scrollHeight - element.clientHeight)
    ).toBeGreaterThan(400);

    await pageScroll.evaluate((element) => (element.scrollTop = 500));
    await page.locator('[data-schedule-scroll]').evaluate((element) => (element.scrollLeft = 160));
    // The header copy follows on the scroll event, a frame later
    await expect
      .poll(() => page.locator('[data-schedule-head]').evaluate((element) => element.scrollLeft))
      .toBe(160);
    const pinned = await page.evaluate((id) => {
      const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
      const head = document.querySelector<HTMLElement>('[data-schedule-head]')!;
      const scroller = document.querySelector<HTMLElement>('[data-schedule-scroll]')!;
      const headMonth = head.querySelector('[data-month-col]')!.getBoundingClientRect();
      const tableMonth = scroller.querySelector('[data-month-col]')!.getBoundingClientRect();
      return {
        headTop: box('[data-schedule-head]').top - box('[data-app-header]').bottom,
        nameLeft:
          box(`[data-schedule-row="${id}"] th`).left - scroller.getBoundingClientRect().left,
        columnShift: headMonth.left - tableMonth.left,
      };
    }, holding.id);
    expect(Math.abs(pinned.headTop)).toBeLessThanOrEqual(1);
    expect(Math.abs(pinned.nameLeft)).toBeLessThanOrEqual(1);
    expect(Math.abs(pinned.columnShift)).toBeLessThanOrEqual(1);

    // A mouse without a trackpad: the sideways control is in view at the top of a long grid
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/schedule?year=${YEAR}&amounts=exact`);
    const rail = page.getByTestId('schedule-grid-rail');
    await expect(rail).toBeVisible();
    const placement = await page.evaluate(() => ({
      railBottom: document.querySelector('[data-schedule-rail]')!.getBoundingClientRect().bottom,
      gridBottom: document.querySelector('[data-schedule-scroll]')!.getBoundingClientRect().bottom,
      viewport: window.innerHeight,
    }));
    expect(placement.gridBottom).toBeGreaterThan(placement.viewport);
    expect(Math.abs(placement.railBottom - placement.viewport)).toBeLessThanOrEqual(1);
    await rail.evaluate((element) => (element.scrollLeft = 0));
    await rail.evaluate((element) => (element.scrollLeft = 200));
    await expect
      .poll(() => page.locator('[data-schedule-scroll]').evaluate((element) => element.scrollLeft))
      .toBe(200);
    await expect
      .poll(() => page.locator('[data-schedule-head]').evaluate((element) => element.scrollLeft))
      .toBe(200);

    // The control shows exactly while the months overflow, and the grid fits at some width
    const fits: boolean[] = [];
    for (const width of [1440, 1920, 2560]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/schedule?year=${YEAR}&amounts=thousands`);
      await expect(page.locator('[data-schedule-row]').first()).toBeVisible();
      const overflow = await page
        .locator('[data-schedule-scroll]')
        .evaluate((element) => element.scrollWidth - element.clientWidth);
      fits.push(overflow <= 1);
      await expect(rail).toBeVisible({ visible: overflow > 1 });
    }
    expect(fits).toContain(true);

    await page.goto(`/schedule/expenses?year=${YEAR}&amounts=exact`);
    expect(await innerVerticalScrollers(page, '#main-content')).toEqual([]);
  } finally {
    for (const id of extra) {
      await page.request.delete(`/api/accounts/${id}/schedule`, { headers });
      await page.request.post(`/api/accounts/${id}/balance`, { headers, data: { balance: '0' } });
      await page.request.delete(`/api/accounts/${id}`, { headers });
    }
  }
});

test('The month dialog scrolls in one place, keeps its close button and returns focus to the cell', async ({
  page,
  holding,
}) => {
  for (const size of [
    { width: 1280, height: 600 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(size);
    await page.goto(`/schedule?year=${YEAR}&m=${APRIL}`);
    const cell = page.locator(
      `[data-schedule-cell][data-account-id="${holding.id}"][data-month="${APRIL}"]:visible`
    );
    await cell.click();
    const dialog = page.getByTestId('schedule-cell-modal');
    await expect(dialog.getByTestId('cell-editor-title')).toBeVisible();
    await openEdit(dialog);

    expect(await innerVerticalScrollers(page, '#schedule-cell-modal')).toEqual([
      'cell-editor-scroll',
    ]);
    const body = dialog.getByTestId('cell-editor-scroll');
    await body.evaluate((element) => (element.scrollTop = element.scrollHeight));
    const close = dialog.getByRole('button', { name: 'Close' });
    await expect(close).toBeInViewport();
    await expect(dialog.getByTestId('cell-editor-save')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(cell).toBeFocused();
  }
});

test('A month the holding was not held is plain and marked, apart from a held month', async ({
  page,
  holding,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // Bought in November of last year: January to October were not held
  await page.goto(`/schedule?year=${YEAR - 1}&amounts=thousands`);
  const row = page.locator(`[data-schedule-row="${holding.id}"]`);
  await expect(row).toBeVisible();

  const cells = await row.evaluate((element) => {
    const surface = getComputedStyle(
      document.querySelector('[data-testid="schedule-grid"]')!
    ).backgroundColor;
    return Array.from(element.querySelectorAll('td'))
      .slice(0, 12)
      .map((cell) => ({
        plain: getComputedStyle(cell).backgroundColor === surface,
        marked: cell.querySelector('[data-not-held]') !== null,
        text: cell.textContent?.trim() ?? '',
      }));
  });
  const notHeld = cells.slice(0, 10);
  const held = cells.slice(10);
  expect(notHeld.every((cell) => cell.plain && cell.marked && cell.text.includes('Not held'))).toBe(
    true
  );
  expect(held.every((cell) => !cell.plain && !cell.marked)).toBe(true);
});

test('An empty month prints a zero on the phone ribbon and in the household row', async ({
  page,
  holding,
}) => {
  // Three years on the seeded holdings have matured, so most months of the year pay nothing
  const year = YEAR + 3;
  const response = await page.request.get(`/api/schedule?year=${year}`);
  const { data } = (await response.json()) as { data: ScheduleYearResponse };
  expect(data.holdings.some((entry) => entry.account_id === holding.id)).toBe(true);
  const empty = data.totals.months.map((amount) => Number(amount) === 0);
  expect(empty.filter(Boolean).length).toBeGreaterThan(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/schedule?year=${year}`);
  const ribbon = page.getByTestId('schedule-ribbon-month');
  await expect(ribbon).toHaveCount(12);
  for (const [index, isEmpty] of empty.entries()) {
    const zero = ribbon.nth(index).locator('[data-empty-month]');
    if (isEmpty) {
      await expect(zero).toBeVisible();
      await expect(zero).toHaveText('0');
    } else {
      await expect(zero).toHaveCount(0);
    }
  }

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/schedule?year=${year}&amounts=thousands`);
  for (const [index, isEmpty] of empty.entries()) {
    if (!isEmpty) continue;
    const cell = page.locator(`[data-month-total="${year}-${String(index + 1).padStart(2, '0')}"]`);
    await expect(cell.locator('[data-amount]')).toBeVisible();
    await expect(cell.locator('[data-amount]')).toHaveText('0');
  }
});

test('Nothing on the phone month view reaches past the screen edge', async ({ page, holding }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/schedule?year=${YEAR}&m=${APRIL}`);
  const view = page.getByTestId('schedule-month-view');
  await expect(view).toContainText(holding.name);

  // scrollWidth of the page does not grow when an ancestor clips, so measure every box
  const overflow = await view.evaluate((element) => {
    const width = document.documentElement.clientWidth;
    return [element, ...Array.from(element.querySelectorAll<HTMLElement>('*'))]
      .filter((node) => node.getClientRects().length > 0 && !node.closest('.sr-only'))
      .map((node) => ({ tag: node.tagName, box: node.getBoundingClientRect() }))
      .filter(({ box }) => box.right > width + 1 || box.left < -1)
      .map(({ tag, box }) => `${tag} ${Math.round(box.left)}..${Math.round(box.right)}`)
      .slice(0, 5);
  });
  expect(overflow).toEqual([]);
});

test('A year with no holding says so and keeps the year switcher', async ({ page, holding }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  // Long before anything was bought, in a workspace that does have schedules
  await page.goto('/schedule?year=2015');
  await expect(page.locator(`[data-schedule-row="${holding.id}"]`)).toHaveCount(0);
  const empty = page.getByTestId('schedule-empty-year');
  await expect(empty).toContainText('Nothing scheduled in 2015');
  await expect(empty).not.toContainText('No holding has a schedule yet');
  await expect(page.getByTestId('schedule-year')).toHaveText('2015');
  await page.getByTestId('schedule-year-next').click();
  await expect(page.getByTestId('schedule-year')).toHaveText('2016');
});

test('Both tables name their year in the caption', async ({ page, holding }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/schedule?year=${YEAR}`);
  await expect(page.locator(`[data-schedule-row="${holding.id}"]`)).toBeVisible();
  const caption = (selector: string) =>
    page
      .locator(`${selector} caption`)
      .evaluate((element) => element.textContent?.replace(/\s+/g, ' ').trim());
  expect(await caption('[data-schedule-table]')).toContain(
    `Income from scheduled holdings in ${YEAR}, by month.`
  );

  // This year: the seeded recurring bills give the expense table rows
  await page.goto('/schedule/expenses');
  const year = await page.getByTestId('schedule-year').textContent();
  expect(await caption('[data-testid="schedule-expense-grid"] table')).toContain(
    `Recurring bills and installments in ${year}, by month.`
  );
});

test('A month picked in the holding details opens there, and switching keeps a typed amount', async ({
  page,
  holding,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/schedule?year=${YEAR}`);
  const name = page.locator(`[data-schedule-row="${holding.id}"] [data-holding-facts-open]`);
  await name.focus();
  await page.keyboard.press('Enter');
  const month = (scope: Locator, key: string) =>
    scope.locator(`[data-holding-month][data-month="${key}"]`);
  const april = month(page.locator(`#holding-facts-${holding.id}`), APRIL);
  await expect(april).toBeVisible();
  await april.press('Enter');

  const dialog = page.getByTestId('schedule-cell-modal');
  const amount = dialog.getByTestId('cell-editor-amount');
  await expect(amount).toHaveText('Rp1.650.000.000');
  await openEdit(dialog);
  await dialog.getByTestId('cell-editor-input').fill('1700000000');
  await month(dialog, `${YEAR}-05`).click();
  await expect(dialog.getByTestId('cell-editor-unsaved')).toBeVisible();
  await dialog.getByRole('button', { name: 'Keep Editing' }).click();
  await expect(dialog.getByTestId('cell-editor-input')).toHaveValue('1.700.000.000');

  await month(dialog, `${YEAR}-05`).click();
  await dialog.getByRole('button', { name: 'Discard and Switch' }).click();
  await expect(amount).toHaveText('No payment');
  await expect(month(dialog, `${YEAR}-05`)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(name).toBeFocused();
});

test('The phone shows an estimated date only for a payment still to come', async ({
  page,
  holding,
}) => {
  const now = new Date();
  const thisYear = now.getUTCFullYear();
  // Monthly on the 28th, bought two years ago: last year is past, next year is ahead
  const saved = await page.request.put(`/api/accounts/${holding.id}/schedule`, {
    headers: await csrfHeaders(page.request),
    data: {
      instrument_group: 'government_bond',
      principal: '500000000',
      coupon_rate_pct: '6.6',
      frequency: 'monthly',
      first_payment_date: `${thisYear - 2}-12-28`,
      purchase_date: `${thisYear - 2}-11-10`,
      maturity_date: `${YEAR + 4}-10-28`,
    },
  });
  expect(saved.ok()).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  const cell = (month: string) =>
    page.locator(
      `[data-schedule-cell][data-account-id="${holding.id}"][data-month="${month}"]:visible`
    );

  const past = `${thisYear - 1}-03`;
  await page.goto(`/schedule?year=${thisYear - 1}&m=${past}`);
  await expect(cell(past)).toBeVisible();
  await expect(cell(past).locator('[data-estimated-date]')).toHaveCount(0);

  const ahead = `${YEAR}-03`;
  await page.goto(`/schedule?year=${YEAR}&m=${ahead}`);
  await expect(cell(ahead).locator('[data-estimated-date]')).toContainText('est. 28 Mar');
});

test('Pays into shows a closed account only for the holding that still names it', async ({
  page,
  holding,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/schedule');
  const headers = await csrfHeaders(page.request);
  const tag = generateTestId();
  const own = await createAccountViaAPI(page.request, {
    name: `Own payout ${tag}`,
    type: 'bank_account',
    balance: 0,
  });
  const others = await createAccountViaAPI(page.request, {
    name: `Other payout ${tag}`,
    type: 'bank_account',
    balance: 0,
  });
  const second = await createAccountViaAPI(page.request, {
    name: `Second bond ${tag}`,
    type: 'bond',
    balance: 0,
  });
  const terms = {
    instrument_group: 'government_bond',
    principal: '50000000',
    coupon_rate_pct: '6',
    frequency: 'semiannual',
    first_payment_date: `${YEAR}-04-15`,
    purchase_date: `${YEAR - 1}-11-10`,
    maturity_date: `${YEAR + 4}-10-15`,
  };
  try {
    for (const [holdingId, payoutId] of [
      [holding.id, own.id],
      [second.id, others.id],
    ]) {
      const saved = await page.request.put(`/api/accounts/${holdingId}/schedule`, {
        headers,
        data: { ...terms, payout_account_id: payoutId },
      });
      expect(saved.ok(), await saved.text()).toBe(true);
    }
    for (const id of [own.id, others.id]) {
      const closed = await page.request.post(`/api/accounts/${id}/close`, { headers });
      expect(closed.ok(), await closed.text()).toBe(true);
    }

    await page.goto(`/schedule?year=${YEAR}`);
    await page.locator(`[data-schedule-row="${holding.id}"] [data-holding-facts-open]`).click();
    await page.locator(`#holding-facts-${holding.id} [data-schedule-edit]`).click();
    const select = page.getByTestId('schedule-terms-payout');
    await expect(select).toHaveValue(own.id);
    const shown = await select.evaluate((element: HTMLSelectElement) =>
      Array.from(element.options)
        .filter((option) => !option.hidden && option.value !== '')
        .map((option) => option.value)
    );
    expect(shown.filter((id) => id === own.id)).toHaveLength(1);
    expect(shown).not.toContain(others.id);
    await expect(select.locator('optgroup[label="Closed"]')).toHaveJSProperty('hidden', true);
  } finally {
    await page.request.delete(`/api/accounts/${second.id}/schedule`, { headers });
    for (const id of [second.id, own.id, others.id]) {
      await page.request.delete(`/api/accounts/${id}`, { headers });
    }
  }
});
