import { expect, test as base } from './test.fixture';
import { createAccountViaAPI, csrfHeaders, generateTestId } from '../helpers';

const history = { key: '2020-12', timestamp: '2020-12-31T12:00:00Z' };

const test = base.extend<{ forecastHistory: string }>({
  forecastHistory: async ({ page }, use) => {
    await page.goto('/forecast');
    const headers = await csrfHeaders(page.request);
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
  const comparison = page.getByTestId('forecast-comparison');
  const range = page.getByTestId('forecast-range');
  const month = page.getByTestId('forecast-month');
  await month.selectOption(forecastHistory);
  await range.selectOption('history');
  await expect(month).toHaveValue(forecastHistory);
  await range.selectOption('projection');
  const first = await month.inputValue();
  await expect(page.getByTestId('forecast-prev')).toBeDisabled();
  const next = page.getByTestId('forecast-next');
  await next.press('Enter');
  const second = await month.inputValue();
  expect(second).not.toBe(first);
  await comparison.selectOption('gains');
  await expect(page.getByTestId('forecast-comparison-gains')).toBeVisible();
  await expect(month).toHaveValue(second);
  await expect(page.getByTestId(`forecast-month-values-gains-projection-${second}`)).toBeVisible();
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
  const assumptionsToggle = page.getByTestId('forecast-assumptions-toggle');
  const rate = page.getByTestId('forecast-apy');
  const comparison = page.getByTestId('forecast-comparison');
  const month = page.getByTestId('forecast-month');
  const yearKey = forecastHistory.slice(0, 4);
  const year = page.getByTestId(`forecast-ledger-year-${yearKey}`);
  const yearToggle = page.getByTestId(`forecast-ledger-year-toggle-${yearKey}`);
  const newRate = forecastAnnualRate === 12 ? '13' : '12';

  const clickAndRefresh = async (action: 'apply' | 'reset', expectedRate: string) => {
    const refreshed = page.waitForResponse(
      (result) => result.ok() && result.url().includes('/api/forecast?_render=html')
    );
    await page.getByTestId(`forecast-${action}`).press('Enter');
    await refreshed;
    await expect(page.getByTestId('forecast-saved-apy')).toHaveAttribute('data-rate', expectedRate);
  };

  try {
    await comparison.selectOption('gains');
    const inspectedMonth = await month.inputValue();
    await expect(yearToggle).toBeVisible();
    await yearToggle.press('Enter');
    await assumptionsToggle.press('Enter');
    await rate.fill(newRate);
    await clickAndRefresh('apply', newRate);
    await expect(comparison).toHaveValue('gains');
    await expect(month).toHaveValue(inspectedMonth);
    await expect(year).toHaveAttribute('open', '');
    await page.reload();
    await expect(rate).toHaveValue(newRate);
    await expect(assumptionsToggle).toBeVisible();
    await assumptionsToggle.press('Enter');
    await clickAndRefresh('reset', '7');
    await page.reload();
    await expect(rate).toHaveValue('7');
  } finally {
    const restored = await page.request.put(settingsUrl, {
      headers: { ...(await csrfHeaders(page.request)), 'X-Requested-With': 'XMLHttpRequest' },
      data: { forecastMonthlyTopup, forecastAnnualRate },
    });
    expect(restored.ok()).toBe(true);
  }
});
