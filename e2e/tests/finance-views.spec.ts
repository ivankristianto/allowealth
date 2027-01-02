import { expect, test } from '@playwright/test';
import {
  createAccountViaAPI,
  createCategoryViaAPI,
  createTransactionViaAPI,
  csrfHeaders,
  generateTestId,
} from '../helpers';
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
  await page.getByRole('link', { name: 'Back to Closed accounts', exact: true }).press('Enter');
  await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
  await page.goto('/accounts/history');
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

  test('lead from the accounts list to what changed a month and its transactions', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const testId = generateTestId();
    const name = `Month changes ${testId}`;
    const { id } = await createAccountViaAPI(page.request, { name, type: 'cash', balance: 100000 });
    const category = await createCategoryViaAPI(page.request, {
      name: `Month changes ${testId}`,
      type: 'expense',
    });
    const now = new Date();
    const middleOf = (monthsAgo: number) =>
      new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsAgo, 15));
    for (const [recordedAt, balance] of [
      [middleOf(2), '100000'],
      [middleOf(1), '70000'],
      [now, '70000'],
    ] as const) {
      const response = await page.request.post(`/api/accounts/${id}/balance`, {
        headers: await csrfHeaders(page.request),
        data: { balance, recorded_at: recordedAt.toISOString() },
      });
      expect(response.ok()).toBe(true);
    }
    await createTransactionViaAPI(page.request, {
      type: 'expense',
      amount: 25000,
      categoryId: category.id,
      accountId: id,
      date: middleOf(1).toISOString().slice(0, 10),
      description: `Groceries ${testId}`,
    });

    await page.goto('/accounts');
    await page.getByTestId('account-row-open').filter({ hasText: name }).tap();
    await page.getByRole('link', { name: 'Balance history' }).tap();

    const lastMonth = middleOf(1).toLocaleDateString('en-US', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
    await page.getByRole('tab', { name: new RegExp(`^${lastMonth}`) }).tap();
    const breakdown = page.getByRole('tabpanel', { name: new RegExp(`^${lastMonth}`) });
    await expect(breakdown.locator('[data-balance-row]')).toHaveText([
      /Started with\s*Rp100\.000/,
      /Money in\s*Rp0/,
      /Money out\s*−Rp25\.000/,
      /Not explained\s*−Rp5\.000/,
      /Ended with\s*Rp70\.000/,
    ]);

    await breakdown.getByRole('link', { name: /^See .* transactions$/ }).tap();
    await expect(page.getByRole('tabpanel', { name: /Transactions/ })).toContainText(
      `Groceries ${testId}`
    );
    await page.goBack();
    await expect(page.getByRole('tab', { name: 'Balance history' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await page.goBack();
    await expect(page).toHaveURL(/\/accounts$/);
  });
});
