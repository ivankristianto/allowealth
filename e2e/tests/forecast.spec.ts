import { expect, test as base } from './test.fixture';

import { createAccountViaAPI, generateTestId } from '../helpers';

const history = { key: '2020-12', timestamp: '2020-12-31T12:00:00Z' };

const test = base.extend<{ forecastHistory: string }>({
  forecastHistory: async ({ page }, use) => {
    await page.goto('/forecast');
    const csrf = (await page.context().cookies()).find((cookie) => cookie.name === 'csrf_token');
    const headers = { 'X-CSRF-Token': csrf ? decodeURIComponent(csrf.value) : '' };
    const { id } = await createAccountViaAPI(page.request, {
      name: `Forecast history ${generateTestId()}`,
      type: 'bank_account',
      balance: 500000,
    });
    try {
      const response = await page.request.post(`/api/accounts/${id}/balance`, {
        headers,
        data: { balance: '250000', recorded_at: history.timestamp },
      });
      expect(response.ok()).toBe(true);
      await use(history.key);
    } finally {
      const cleared = await page.request.post(`/api/accounts/${id}/balance`, {
        headers,
        data: { balance: '0' },
      });
      expect(cleared.ok()).toBe(true);
      const response = await page.request.delete(`/api/accounts/${id}`, { headers });
      expect(response.ok()).toBe(true);
    }
  },
});

test('Forecast range and comparison share the inspected month', async ({
  page,
  forecastHistory,
}) => {
  await page.goto('/forecast');
  const comparison = page.getByLabel('Comparison', { exact: true });
  const range = page.getByLabel('Chart range');
  const month = page.getByLabel('Inspect month', { exact: true });
  await month.selectOption(forecastHistory);
  await range.selectOption('history');
  await expect(month).toHaveValue(forecastHistory);
  await range.selectOption('projection');
  const first = await month.inputValue();
  await expect(page.getByRole('button', { name: 'Previous month' })).toBeDisabled();
  const next = page.getByRole('button', { name: 'Next month' });
  await next.press('Enter');
  const second = await month.inputValue();
  expect(second).not.toBe(first);
  await comparison.selectOption('gains');
  await expect(page.getByRole('img', { name: /Monthly gains comparison/ })).toBeVisible();
  await expect(month).toHaveValue(second);
  await expect(
    page.locator(`[data-forecast-month="${second}"]:visible`).getByText('Actual net savings')
  ).toBeVisible();
  await range.selectOption('history');
  await expect(month).toHaveValue(first);
});

test('Apply refreshes Forecast and Reset persists defaults across reloads', async ({
  page,
  forecastHistory,
}) => {
  await page.goto('/forecast');
  const settingsUrl = '/api/workspace/settings';
  const response = await page.request.get(settingsUrl);
  const { forecastMonthlyTopup, forecastAnnualRate } = (await response.json()).data.settings;
  const assumptions = page.locator('[data-forecast-assumptions]');
  const rate = page.getByLabel('Expected APY (%)', { exact: true });
  const comparison = page.getByLabel('Comparison', { exact: true });
  const month = page.getByLabel('Inspect month', { exact: true });
  const year = page.locator(`details[data-ledger-year="${forecastHistory.slice(0, 4)}"]`);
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
