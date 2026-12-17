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

for (const report of ['income', 'expenses'] as const) {
  test(`@mobile ${report} preserves report history after a category drilldown`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/reports/${report}?range=monthly&currency=IDR`);
    const root = page.locator(`[data-report-page="${report}"]`);
    const summary = root.locator('[data-island-region="summary"]');
    const period = root.locator('[data-period-trigger]:visible');
    await expect(page).toHaveURL(/period=/);
    const initialURL = page.url();
    const initialLabel = await period.innerText();
    const initialSummary = await summary.innerText();

    await root.getByRole('button', { name: 'Previous period', exact: true }).click();
    await expect(page).not.toHaveURL(initialURL);
    const previousURL = page.url();
    const previousLabel = await period.innerText();
    const previousSummary = await summary.innerText();
    const details = root.locator('[data-view-details]').first();
    await details.click();
    const dialog = page.locator('#category-drilldown-modal');
    await expect(dialog.locator('[data-category-drilldown-content]')).toBeVisible();
    await expect.poll(() => page.evaluate(() => !!history.state?.overlayEntry)).toBe(true);

    await page.goBack();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(previousURL);
    await page.goBack();
    await expect(period).toHaveText(initialLabel, { useInnerText: true });
    await expect(summary).toHaveText(initialSummary, { useInnerText: true });
    await page.goForward();
    await expect(period).toHaveText(previousLabel, { useInnerText: true });
    await expect(summary).toHaveText(previousSummary, { useInnerText: true });

    const yearly = root.getByRole('button', { name: 'Yearly', exact: true });
    await yearly.focus();
    await page.keyboard.press('Space');
    await expect(yearly).toHaveAttribute('aria-pressed', 'true');
    await expect(yearly).toBeFocused();
  });
}

test('@mobile expenses keep category labels and complete amounts reachable at 320px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto('/reports/expenses?currency=IDR');
  const categories = page.getByRole('region', { name: 'Spending by category', exact: true });
  const details = categories.getByRole('button', { name: /^View detailed breakdown for/ }).first();
  const label = details.locator('span').first();
  await expect(label).toBeVisible();
  const geometry = await label.evaluate((node) => {
    const label = node.getBoundingClientRect();
    const row = node.closest('tr')!.getBoundingClientRect();
    return { width: label.width, withinRow: label.top >= row.top && label.bottom <= row.bottom };
  });
  expect(geometry.width).toBeGreaterThan(26);
  expect(geometry.withinRow).toBe(true);

  const members = page.getByRole('region', { name: 'Spending by member', exact: true });
  await members.focus();
  await members.press('ArrowRight');
  await expect.poll(() => members.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);
  const netTotal = members.locator('tfoot td:visible').last();
  await netTotal.scrollIntoViewIfNeeded();
  await expect(netTotal).toBeInViewport();
  await expect(netTotal).toHaveText(/\d/);
});

test('@mobile income keeps the breadcrumb and report tables inside the narrow viewport', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto('/reports/income?currency=IDR');
  const breadcrumb = page.getByRole('navigation', { name: 'Breadcrumb' });
  const current = breadcrumb.locator('[aria-current="page"]');
  await expect(current).toHaveText('Income');
  await expect(breadcrumb.getByRole('link', { name: 'Overview' })).toBeInViewport();
  expect(
    await current.evaluate((node) => {
      const text = document.createRange();
      text.selectNodeContents(node);
      const clip = node.closest('nav')!.firstElementChild!.getBoundingClientRect();
      return text.getBoundingClientRect().right <= clip.right;
    })
  ).toBe(true);
  for (const name of ['Income sources', 'Income by member', 'Transaction history']) {
    const region = page.getByRole('region', { name, exact: true });
    await expect(region).toBeVisible();
    expect(await region.evaluate((node) => node.getBoundingClientRect().right <= innerWidth)).toBe(
      true
    );
  }
});

test('@mobile the expense split draws after scrolling and clears for an empty month', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/reports/expenses?currency=IDR');
  const split = page.getByRole('region', { name: 'Recurring versus one-time expenses' });
  const chart = split.getByRole('img', { name: 'Recurring and one-time expense share' });
  await chart.scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      chart.evaluate((canvas: HTMLCanvasElement) => {
        const pixels = canvas
          .getContext('2d')!
          .getImageData(0, 0, canvas.width, canvas.height).data;
        return pixels.some((channel, index) => index % 4 === 3 && channel > 0);
      })
    )
    .toBe(true);

  await page.locator('[data-period-trigger]:visible').click();
  await page.locator('[data-period-options-list]:popover-open [data-period-option]').last().click();
  await expect(split.getByText('No expense data available for this period.')).toBeVisible();
  await expect(chart).toHaveCount(0);
});
