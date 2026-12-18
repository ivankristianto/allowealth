import { expect, test } from '@playwright/test';
import { createAccountViaAPI, csrfHeaders, generateTestId } from '../helpers';
import { formatExactCurrency } from '../../src/lib/formatting/currency';

test('shows the full account history balance at 320px after navigating from the chooser', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const name = `History ${generateTestId()}`;
  const balance = 9876543210.12;
  await createAccountViaAPI(page.request, { name, type: 'cash', balance });

  await page.goto('/accounts/history');
  const account = page.getByRole('link', { name: new RegExp(name) });
  await account.focus();
  await page.keyboard.press('Enter');

  const currentBalance = page.getByTestId('history-current-balance');
  await expect(currentBalance).toHaveText(formatExactCurrency(String(balance), 'IDR'));
  const bounds = await currentBalance.boundingBox();
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(320);
  await expect
    .poll(() => currentBalance.evaluate((value) => value.scrollWidth <= value.clientWidth))
    .toBe(true);
});

test('keeps balance history available when an account is closed', async ({ page }) => {
  const name = `Closed history ${generateTestId()}`;
  const { id } = await createAccountViaAPI(page.request, { name, type: 'cash', balance: 0 });
  const response = await page.request.post(`/api/accounts/${id}/close`, {
    headers: await csrfHeaders(page.request),
  });
  expect(response.ok()).toBe(true);

  await page.goto('/accounts/closed');
  await page.getByRole('link', { name, exact: true }).press('Enter');
  await expect(page.getByTestId('history-current-balance')).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Breadcrumb' })
    .getByRole('link', { name: 'History' })
    .press('Enter');
  await expect(page.getByRole('link', { name: new RegExp(`${name}.*Closed`) })).toBeVisible();
});

test('opens Bulk Add at 320px after navigating to a category search with no results', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/budget/categories');
  await page.getByRole('searchbox', { name: 'Search categories' }).fill(generateTestId());
  await page.getByRole('searchbox').press('Enter');

  await expect(
    page.getByRole('row', { name: /No categories found/ }).locator('svg.lucide-tag')
  ).toBeVisible();

  const bulkAdd = page.getByTestId('bulk-add-btn');
  const bounds = await bulkAdd.boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(320);
  await bulkAdd.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Bulk Add Categories' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(bulkAdd).toBeFocused();
});

test.describe('Account Detail tabs', () => {
  test.use({ hasTouch: true });

  test('fit 44px touch targets at 320px and keep keyboard navigation after opening an account', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    const name = `Account tabs ${generateTestId()}`;
    await createAccountViaAPI(page.request, { name, type: 'cash', balance: 0 });

    await page.goto('/accounts');
    await page.getByTestId('account-row-open').filter({ hasText: name }).tap();
    await page.getByRole('link', { name: 'Open account and transactions' }).tap();

    const tabs = page.getByRole('tablist', { name: 'Account views' });
    const transactions = tabs.getByRole('tab', { name: /Transactions/ });
    const history = tabs.getByRole('tab', { name: 'Balance history' });
    for (const tab of [transactions, history]) {
      await expect(tab).toBeVisible();
      const bounds = (await tab.boundingBox())!;
      expect(bounds.height).toBeGreaterThanOrEqual(44);
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(320);
    }

    await transactions.press('ArrowRight');
    await expect(history).toBeFocused();
    await expect(page.getByRole('tabpanel', { name: 'Balance history' })).toBeVisible();
    await transactions.tap();
    await expect(page.getByRole('tabpanel', { name: /Transactions/ })).toBeVisible();
    await history.tap();
    await expect(history).toHaveAttribute('aria-selected', 'true');

    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(history).toHaveCSS('min-height', '36px');
  });
});
