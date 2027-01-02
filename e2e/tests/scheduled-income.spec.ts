import type { Page } from '@playwright/test';
import { expect, test as base } from './test.fixture';
import { createAccountViaAPI, csrfHeaders, generateTestId } from '../helpers';
import { DEFAULT_CATEGORY_COLOR } from '../../src/lib/category-colors';
import type { ScheduleYearResponse } from '../../src/lib/contracts/schedule';

const SIZES = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 800 },
] as const;

interface Holding {
  id: string;
  name: string;
  landingId: string;
  landingName: string;
  categoryId: string;
  categoryName: string;
}

// Monthly on the 1st, so this month's payment is always due by today
const test = base.extend<{ holding: Holding }>({
  holding: async ({ page }, use) => {
    await page.goto('/recurring');
    const headers = await csrfHeaders(page.request);
    const tag = generateTestId();
    const name = `Income bond ${tag}`;
    const landingName = `Coupon account ${tag}`;
    const categoryName = `Coupons ${tag}`;
    const { id } = await createAccountViaAPI(page.request, { name, type: 'bond', balance: 0 });
    const landing = await createAccountViaAPI(page.request, {
      name: landingName,
      type: 'bank_account',
      balance: 0,
    });
    const category = await page.request.post('/api/categories', {
      headers,
      data: {
        name: categoryName,
        type: 'income',
        income_source_type: 'passive',
        icon: 'tag',
        color: DEFAULT_CATEGORY_COLOR,
      },
    });
    expect(category.ok(), await category.text()).toBe(true);
    const categoryId = ((await category.json()) as { data: { id: string } }).data.id;
    const year = new Date().getUTCFullYear();
    const saved = await page.request.put(`/api/accounts/${id}/schedule`, {
      headers,
      data: {
        instrument_group: 'government_bond',
        principal: '120000000',
        coupon_rate_pct: '6',
        frequency: 'monthly',
        first_payment_date: `${year - 1}-01-01`,
        purchase_date: `${year - 2}-12-15`,
        maturity_date: `${year + 4}-12-01`,
      },
    });
    expect(saved.ok()).toBe(true);
    try {
      await use({
        id,
        name,
        landingId: landing.id,
        landingName,
        categoryId,
        categoryName,
      });
    } finally {
      await page.request.delete(`/api/accounts/${id}/schedule`, { headers });
      await page.request.delete(`/api/accounts/${id}`, { headers });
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

for (const size of SIZES) {
  test(`Recurring's queue lists scheduled income at ${size.width}x${size.height} with no console errors`, async ({
    page,
    holding,
  }, testInfo) => {
    const errors = collectErrors(page);
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.goto('/recurring?view=list');

    const queue = page.locator('#recurring-list-view');
    const row = queue
      .locator('[data-testid="recurring-scheduled-payment"]:visible')
      .filter({ hasText: holding.name })
      .first();
    await expect(row).toBeVisible();
    await expect(row).toContainText('Rp600.000');
    await expect(row).toContainText('From the schedule');
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    ).toBeLessThanOrEqual(0);
    await queue.screenshot({ path: testInfo.outputPath(`scheduled-income-${size.name}.png`) });

    await queue.locator('[data-pending-filter="expense"]').click();
    await expect(row).toBeHidden();
    await queue.locator('[data-pending-filter="all"]').click();
    await expect(row).toBeVisible();

    await page.locator('[data-recurring-view="calendar"]').click();
    const chip = page
      .locator(
        '#recurring-calendar-view [data-testid="recurring-calendar-scheduled-payment"]:visible'
      )
      .filter({ hasText: holding.name })
      .first();
    await expect(chip).toBeVisible();
    await expect(chip).toContainText('From the schedule');

    // The same form sits in the schedule's month dialog while the month is open
    const month = new Date().toISOString().slice(0, 7);
    await page.goto(`/schedule?m=${month}`);
    await page
      .locator(
        `[data-schedule-cell][data-account-id="${holding.id}"][data-month="${month}"]:visible`
      )
      .click();
    const record = page.getByTestId('cell-editor-record');
    await record.locator('summary').click();
    await expect(record.getByTestId('payment-amount')).toHaveValue('600.000');
    await page
      .locator('#schedule-cell-modal')
      .screenshot({ path: testInfo.outputPath(`cell-record-${size.name}.png`) });
    expect(errors).toEqual([]);
  });
}

test('Recording a scheduled payment on Recurring shows it received on the schedule', async ({
  page,
  holding,
}) => {
  const errors = collectErrors(page);
  const month = new Date().toISOString().slice(0, 7);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/recurring?view=list&month=${month}`);

  const row = page
    .locator('#recurring-list-view [data-testid="recurring-scheduled-payment"]:visible')
    .filter({ hasText: holding.name })
    .and(page.locator(`[data-month="${month}"]`));
  await row.getByRole('button', { name: /^Record / }).click();

  const dialog = page.locator('#scheduled-payment-modal');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('payment-amount')).toHaveValue('600.000');
  await dialog.getByTestId('payment-account').selectOption(holding.landingId);
  await dialog.getByTestId('payment-category').selectOption(holding.categoryId);
  const posted = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/schedule/payments') && response.request().method() === 'POST'
  );
  await dialog.getByTestId('payment-submit').click();
  const response = await posted;
  expect(response.status()).toBe(201);
  const { data } = (await response.json()) as { data: { transaction_id: string } };

  await expect(dialog).toBeHidden();
  // Received leaves the queue, like a confirmed occurrence, and shows as received on the calendar
  await expect(row).toHaveCount(0);
  await expect(
    page
      .locator(`#recurring-list-view [data-month="${month}"]:visible`)
      .filter({ hasText: holding.name })
  ).toHaveCount(0);
  await page.locator('[data-recurring-view="calendar"]').click();
  const received = page
    .locator('#recurring-calendar-view [data-testid="recurring-calendar-received-payment"]:visible')
    .filter({ hasText: holding.name })
    .first();
  await expect(received).toContainText('Received');

  const year = await page.request.get(`/api/schedule?year=${month.slice(0, 4)}`);
  const schedule = ((await year.json()) as { data: ScheduleYearResponse }).data;
  const cell = schedule.holdings
    .find((entry) => entry.account_id === holding.id)!
    .cells.find((entry) => entry.month === month)!;
  expect(cell).toMatchObject({ basis: 'received', amount: '600000' });

  await page.goto(`/schedule?m=${month}`);
  await page
    .locator(`[data-schedule-cell][data-account-id="${holding.id}"][data-month="${month}"]:visible`)
    .click();
  await expect(page.getByTestId('cell-editor-title')).toHaveText(holding.name);
  await expect(page.getByTestId('cell-editor-amount')).toHaveText('Rp600.000');
  await expect(page.getByTestId('cell-editor-record')).toHaveCount(0);
  expect(errors).toEqual([]);

  const headers = await csrfHeaders(page.request);
  await page.request.delete(`/api/transactions/${data.transaction_id}`, { headers });
});

test('Recording from the month dialog on a phone marks the month received', async ({
  page,
  holding,
}) => {
  const errors = collectErrors(page);
  const month = new Date().toISOString().slice(0, 7);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/schedule?m=${month}`);
  await page
    .locator(`[data-schedule-cell][data-account-id="${holding.id}"][data-month="${month}"]:visible`)
    .click();
  const record = page.getByTestId('cell-editor-record');
  await record.locator('summary').click();
  await record.getByTestId('payment-account').selectOption(holding.landingId);
  await record.getByTestId('payment-category').selectOption(holding.categoryId);
  const posted = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/schedule/payments') && response.request().method() === 'POST'
  );
  await record.getByTestId('payment-submit').click();
  const response = await posted;
  expect(response.status()).toBe(201);
  const { data } = (await response.json()) as { data: { transaction_id: string } };

  await expect(page.locator('#schedule-cell-modal')).toBeHidden();
  await expect(
    page.locator(`[data-schedule-cell][data-account-id="${holding.id}"]:visible`)
  ).toBeFocused();
  const year = await page.request.get(`/api/schedule?year=${month.slice(0, 4)}`);
  const schedule = ((await year.json()) as { data: ScheduleYearResponse }).data;
  const cell = schedule.holdings
    .find((entry) => entry.account_id === holding.id)!
    .cells.find((entry) => entry.month === month)!;
  expect(cell).toMatchObject({ basis: 'received', amount: '600000' });
  expect(errors).toEqual([]);

  const headers = await csrfHeaders(page.request);
  await page.request.delete(`/api/transactions/${data.transaction_id}`, { headers });
});
