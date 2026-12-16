import { expect, test } from './test.fixture';

test('Forecast fits the viewport and keeps all monthly ledger amounts visible', async ({
  page,
}) => {
  await page.goto('/forecast');
  const year = page.locator('details[data-ledger-year]').first();
  await year.locator('summary').press('Enter');
  const month = year.locator('[data-ledger-month-row]').first();
  await expect(month.getByText('Forecast interest', { exact: true })).toBeVisible();
  await expect(month.getByText('Actual net savings', { exact: true })).toBeVisible();
  for (const width of [320, 390, 517, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const clips = await page.evaluate(() => {
      const ledger = document.querySelector('#forecast-ledger-title')?.parentElement?.parentElement;
      const clipped = Array.from(ledger?.querySelectorAll('dd') ?? []).filter(
        (value) => value.clientWidth && value.scrollWidth > value.clientWidth + 1
      );
      return {
        page: document.documentElement.scrollWidth > innerWidth,
        ledger: !ledger || ledger.scrollWidth > ledger.clientWidth + 1,
        amounts: clipped.map((value) => value.textContent),
      };
    });
    expect(clips).toEqual({ page: false, ledger: false, amounts: [] });
  }
});

test('Forecast range and comparison share the inspected month', async ({ page }) => {
  await page.goto('/forecast');
  const comparison = page.getByLabel('Comparison', { exact: true });
  const range = page.getByLabel('Chart range');
  const month = page.getByLabel('Inspect month', { exact: true });
  await range.selectOption('projection');
  const first = await month.inputValue();
  await expect(page.getByRole('button', { name: 'Previous month' })).toBeDisabled();
  const next = page.getByRole('button', { name: 'Next month' });
  await next.press('Enter');
  const second = await month.inputValue();
  expect(second).not.toBe(first);
  await comparison.selectOption('gains');
  await expect(page.getByRole('heading', { name: 'Monthly gains comparison' })).toBeVisible();
  await expect(month).toHaveValue(second);
  await expect(
    page.locator(`[data-forecast-month="${second}"]:visible`).getByText('Actual net savings')
  ).toBeVisible();
  await range.selectOption('history');
  await expect(month).toHaveValue(first);
});

test('Apply refreshes Forecast and Reset persists defaults across reloads', async ({ page }) => {
  await page.goto('/forecast');
  const settingsUrl = '/api/workspace/settings';
  const response = await page.request.get(settingsUrl);
  const { forecastMonthlyTopup, forecastAnnualRate } = (await response.json()).data.settings;
  const assumptions = page.locator('[data-forecast-assumptions]');
  const rate = page.getByLabel('Expected APY (%)', { exact: true });
  const comparison = page.getByLabel('Comparison', { exact: true });
  const month = page.getByLabel('Inspect month', { exact: true });
  const year = page.locator('details[data-ledger-year]').first();
  const csrf = (await page.context().cookies()).find((cookie) => cookie.name === 'csrf_token');
  const newRate = forecastAnnualRate === 12 ? '13' : '12';

  const clickAndRefresh = async (name: string) => {
    const refreshed = page.waitForResponse(
      (result) => result.ok() && result.url().includes('/api/forecast?_render=html')
    );
    await page.getByRole('button', { name, exact: true }).press('Enter');
    await refreshed;
    await expect(assumptions.getByRole('status')).toHaveText('Assumptions saved.');
    await expect(page.locator('[data-island-region="ledger"]')).not.toHaveAttribute(
      'aria-busy',
      'true'
    );
  };

  try {
    await comparison.selectOption('gains');
    const inspectedMonth = await month.inputValue();
    await year.locator('summary').press('Enter');
    await assumptions.locator('summary').press('Enter');
    await rate.fill(newRate);
    await clickAndRefresh('Apply');
    await expect(comparison).toHaveValue('gains');
    await expect(month).toHaveValue(inspectedMonth);
    await expect(year).toHaveAttribute('open', '');
    await page.reload();
    await expect(rate).toHaveValue(newRate);
    await assumptions.locator('summary').press('Enter');
    await clickAndRefresh('Reset');
    await page.reload();
    await expect(rate).toHaveValue('7');
  } finally {
    const restored = await page.request.put(settingsUrl, {
      headers: { 'X-CSRF-Token': csrf?.value ?? '', 'X-Requested-With': 'XMLHttpRequest' },
      data: { forecastMonthlyTopup, forecastAnnualRate },
    });
    expect(restored.ok()).toBe(true);
  }
});
