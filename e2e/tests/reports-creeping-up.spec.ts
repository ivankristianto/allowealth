import { randomUUID } from 'node:crypto';
import {
  createAccountViaAPI,
  createCategoryViaAPI,
  createTransactionViaAPI,
} from '../helpers/api-helpers';
import { expect, test } from './test.fixture';

const MONTHLY_AMOUNTS = [100_000, 100_000, 100_000, 150_000, 160_000, 170_000];

test('a rising category opens its months and the transactions behind them', async ({ page }) => {
  const name = `Rising ${randomUUID()}`;
  const category = await createCategoryViaAPI(page.request, { name, type: 'expense' });
  const account = await createAccountViaAPI(page.request, { name, type: 'cash', balance: 0 });
  const now = new Date();
  const dayInMonth = (monthsAgo: number, day: number) =>
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsAgo, day))
      .toISOString()
      .slice(0, 10);
  const spend = (amount: number, date: string) =>
    createTransactionViaAPI(page.request, {
      type: 'expense',
      amount,
      categoryId: category.id,
      accountId: account.id,
      date,
      description: name,
    });
  await spend(1_000, dayInMonth(7, 15));
  for (const [index, amount] of MONTHLY_AMOUNTS.entries()) {
    await spend(amount, dayInMonth(MONTHLY_AMOUNTS.length - index, 15));
  }

  await page.goto('/reports?currency=IDR');
  const row = page.locator(`[data-creeping-category="${category.id}"]`);
  const more = page.getByTestId('creeping-up').locator('summary');
  if (!(await row.isVisible())) await more.click();
  await expect(row).toContainText('+60%');
  await row.click();

  const sheet = page.getByRole('dialog', { name });
  await expect(sheet).toContainText('Rp60.000 more a month');
  await expect.poll(() => page.evaluate(() => !!history.state?.overlayEntry)).toBe(true);
  await page.goBack();
  await expect(sheet).toBeHidden();
  await expect(row).toBeFocused();

  await row.click();
  await sheet.getByRole('link', { name: 'See transactions' }).click();
  await expect(page).toHaveURL(/\/transactions\?/);
  await expect(page.locator('[data-transaction-card]')).toHaveCount(3);
  await expect(page.locator('#transaction-list')).toContainText('Rp480.000');
});
