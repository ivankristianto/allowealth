import { expect, test } from './test.fixture';

test('downloads a filtered CSV after navigating from Data at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/settings/data');
  await page.getByRole('link', { name: /Export transactions/ }).press('Enter');

  const apply = page.getByRole('button', { name: 'Apply filters' });
  await expect(apply).toBeVisible();
  expect(
    await apply.evaluate((element) => element.getBoundingClientRect().right)
  ).toBeLessThanOrEqual(320);

  await page.getByLabel('Search').fill('synthetic search');
  await apply.press('Enter');
  await expect(page.getByText('No transactions match')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Download CSV' })).toHaveCount(0);

  await page.getByLabel('Search').fill('salary');
  await apply.press('Enter');
  await expect(page).toHaveURL(/search=salary/);

  const csv = page.getByRole('link', { name: 'Download CSV' });
  const download = page.waitForEvent('download');
  await csv.press('Enter');
  expect((await download).suggestedFilename()).toMatch(/^transactions_.*\.csv$/);
  expect(new URL((await download).url()).searchParams.get('search')).toBe('salary');
});
