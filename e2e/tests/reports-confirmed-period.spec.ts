import { expect, test } from './test.fixture';

const overview = '/reports?range=monthly';

test.beforeEach(async ({ page, baseURL }) => {
  if (!baseURL) return;
  const origin = new URL(baseURL).origin;
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort()
  );
});

test('a failed refresh keeps the confirmed period, amounts and links until retry succeeds', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(overview);
  const report = page.locator('[data-report-page="overview"]');
  const previous = page.getByRole('button', { name: 'Previous period', exact: true });
  const period = page.locator('[data-period-trigger]:visible');
  const summary = report.locator('[data-summary-cards]');
  const details = page.getByRole('link', { name: 'Expense Report', exact: true });
  await expect(previous).toBeEnabled();
  const originalUrl = page.url();
  const originalPeriod = await period.innerText();
  const originalSummary = await summary.innerText();
  const originalDetails = await details.getAttribute('href');
  let shouldFail = true;

  await page.route(/\/api\/reports\?/, async (route) => {
    if (shouldFail) {
      shouldFail = false;
      await route.fulfill({ status: 500, body: 'Synthetic refresh failure' });
    } else {
      await route.continue();
    }
  });
  await previous.click();
  await expect(report.locator('[data-report-error-message]')).toContainText('Still showing');
  await expect(page).toHaveURL(originalUrl);
  await expect(period).toHaveText(originalPeriod, { useInnerText: true });
  await expect(summary).toHaveText(originalSummary, { useInnerText: true });
  await expect(details).toHaveAttribute('href', originalDetails!);

  await report.getByRole('button', { name: 'Retry' }).click();
  await expect(page).not.toHaveURL(originalUrl);
  await expect(details).not.toHaveAttribute('href', originalDetails!);
  const confirmedUrl = page.url();
  await page.goBack();
  await expect(page).toHaveURL(originalUrl);
  await expect(details).toHaveAttribute('href', originalDetails!);
  await page.goForward();
  await expect(page).toHaveURL(confirmedUrl);
  await expect(details).not.toHaveAttribute('href', originalDetails!);
});

test('an invalid period is disclosed and the URL matches the displayed report', async ({
  page,
}) => {
  await page.goto('/reports?range=monthly&period=2099-99');
  await expect(page.locator('[data-report-unavailable]')).toBeVisible();
  await expect(page).not.toHaveURL(/2099-99/);
  const canonical = new URL(page.url()).searchParams.get('period');
  await expect(
    page.locator('[data-period-range="monthly"]:visible [data-period-input]')
  ).toHaveValue(canonical!);
  await expect(page.locator('[data-cash-period]').last()).toHaveAttribute(
    'data-cash-period',
    canonical!
  );
});

test('range changes keep keyboard focus and detail breadcrumbs preserve period and currency', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(overview);
  const yearly = page.locator('[data-range="yearly"]:visible');
  await yearly.focus();
  await page.keyboard.press('Space');
  await expect(yearly).toHaveAttribute('aria-pressed', 'true');
  await expect(yearly).toBeFocused();
  await expect(page.locator('[data-cash-period]')).toHaveCount(3);
  const confirmed = new URL(page.url());
  await page.getByRole('link', { name: 'Expense Report', exact: true }).click();
  await expect(page).toHaveURL(/\/reports\/expenses\?/);
  await page.getByRole('link', { name: 'Overview', exact: true }).click();
  await expect(page).toHaveURL(confirmed.href);
  await expect(yearly).toHaveAttribute('aria-pressed', 'true');
});

test('browser Back closes the shared drawer before restoring report history', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(overview);
  await expect(page).toHaveURL(/period=/);
  const initial = page.url();
  await page.getByRole('button', { name: 'Previous period', exact: true }).click();
  await expect(page).not.toHaveURL(initial);
  const confirmed = page.url();
  const drawer = page.locator('#transaction-drawer');
  await page.locator('[data-open-transaction-drawer]:visible').first().click();
  await expect(drawer).toHaveClass(/drawer-open/);
  await expect.poll(() => page.evaluate(() => !!history.state?.overlayEntry)).toBe(true);
  await page.goBack();
  await expect(drawer).not.toHaveClass(/drawer-open/);
  await expect(page).toHaveURL(confirmed);
});

test('member spending uses the same confirmed state and retry', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/reports/members?range=monthly&currency=IDR');
  await expect(page).toHaveURL(/period=/);
  const confirmed = page.url();
  const members = page.locator('[data-island-region="members"]');
  const summary = await members.innerText();
  let shouldFail = true;
  await page.route(/\/api\/reports\/members\?/, async (route) => {
    if (shouldFail) {
      shouldFail = false;
      await route.fulfill({ status: 500, body: 'Synthetic refresh failure' });
    } else {
      await route.continue();
    }
  });
  await page.getByRole('button', { name: 'Previous period', exact: true }).click();
  await expect(page.locator('[data-report-error-message]')).toContainText('Still showing');
  await expect(page).toHaveURL(confirmed);
  await expect(members).toHaveText(summary, { useInnerText: true });
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page).not.toHaveURL(confirmed);
  const nextPeriod = new URL(page.url()).searchParams.get('period')!;
  const back = new URL(
    await page.getByRole('link', { name: 'Expenses', exact: true }).getAttribute('href')!,
    page.url()
  );
  expect(back.searchParams.get('period')).toBe(nextPeriod);
  expect(back.searchParams.get('currency')).toBe('IDR');
});
