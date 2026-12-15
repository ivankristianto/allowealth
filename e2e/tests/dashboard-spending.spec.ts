import {
  createAccountViaAPI,
  createCategoryViaAPI,
  createTransactionViaAPI,
  generateTestId,
} from '../helpers';
import { test, expect } from './test.fixture';

test('reveals Other by keyboard and preserves dashboard data after navigation and refresh @mobile', async ({
  page,
  request,
  dashboardPage,
}, testInfo) => {
  const runId = generateTestId();
  const { id: accountId } = await createAccountViaAPI(request, {
    name: `Dashboard wallet ${runId}`,
    type: 'bank_account',
    balance: 100000,
  });

  const otherCategory = `Dashboard small expense ${runId}`;
  for (const amount of [1, 10, 100, 1000, 10000]) {
    const name = amount === 1 ? otherCategory : `Dashboard expense ${amount} ${runId}`;
    const { id: categoryId } = await createCategoryViaAPI(request, { name, type: 'expense' });
    await createTransactionViaAPI(request, {
      type: 'expense',
      amount,
      accountId,
      categoryId,
      description: name,
    });
  }

  await dashboardPage.gotoDashboard();
  const spending = page.getByTestId('spending-chart');
  const other = spending.getByTestId('dashboard-spending-other');
  const breakdown = spending.getByRole('list', { name: 'Categories included in Other' });

  await other.focus();
  await other.press('Enter');
  await expect(breakdown.getByRole('listitem').filter({ hasText: otherCategory })).toContainText(
    'Rp1'
  );
  await expect(other).toBeFocused();
  await other.press('Space');
  await expect(breakdown).toBeHidden();

  const recent = page.getByTestId('recent-transactions');
  await expect(recent.getByRole('listitem').filter({ hasText: otherCategory })).toBeVisible();
  const total = await dashboardPage.getTotalExpenses();
  expect(total).toBeGreaterThanOrEqual(11111);

  await recent.getByRole('link', { name: 'View all transactions' }).click();
  await expect(page).toHaveURL(/\/transactions/);
  const homeName = testInfo.project.name === 'mobile-chrome' ? 'Home' : 'Dashboard';
  await page.getByRole('navigation').getByRole('link', { name: homeName, exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await page.reload();
  expect(await dashboardPage.getTotalExpenses()).toBe(total);
});
