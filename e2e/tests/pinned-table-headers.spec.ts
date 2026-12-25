import type { Locator } from '@playwright/test';
import { expect, test } from './test.fixture';

const topOf = (locator: Locator) =>
  locator.evaluate((element) => Math.round(element.getBoundingClientRect().top));

test('the Forecast month names stay in view while its box scrolls', async ({ page }) => {
  await page.goto('/recurring/forecast');
  const box = page.getByRole('region', { name: 'Projected monthly amounts' });
  const month = box.getByRole('columnheader').nth(1);
  const firstRow = box.locator('tbody tr').first();
  await expect(month).toBeVisible();
  const headerTop = await topOf(month);
  const rowTop = await topOf(firstRow);

  await box.evaluate((element) => {
    element.scrollTop = 100;
  });

  await expect.poll(() => topOf(firstRow)).toBe(rowTop - 100);
  expect(await topOf(month)).toBe(headerTop);
});

test('the budget categories header sticks under the app header', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await page.goto('/budget/categories');
  test.skip(
    !(await page.evaluate(() => CSS.supports('named-feature(single-axis-scroll-container)'))),
    'This browser has no single-axis scroll containers'
  );
  const table = page.getByTestId('categories-table');
  const header = table.locator('thead');
  const appHeaderBottom = () =>
    page
      .locator('[data-app-header]')
      .evaluate((element) => Math.round(element.getBoundingClientRect().bottom));

  await table.evaluate((element) => {
    const middle = element.getBoundingClientRect().top + element.offsetHeight / 2;
    window.scrollBy(0, middle - window.innerHeight / 2);
  });
  await expect.poll(async () => (await topOf(header)) - (await appHeaderBottom())).toBe(0);

  const editButtons = table.getByTestId('category-edit-btn').filter({ visible: true });
  await editButtons.nth(6).focus();
  const headerBottom = (await topOf(header)) + (await header.evaluate((e) => e.clientHeight));
  for (let step = 0; step < 12; step += 1) {
    await page.keyboard.press('Shift+Tab');
    expect(await topOf(page.locator(':focus'))).toBeGreaterThanOrEqual(headerBottom);
  }
  await expect(editButtons.first()).toBeFocused();
});
