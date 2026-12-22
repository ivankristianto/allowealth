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
  await dashboardPage.gotoDashboard();
  const before = await dashboardPage.getTotalExpenses();
  const date = await page.locator('body').evaluate((body) =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: body.dataset.workspaceTimezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date())
  );
  const amounts = [10000, 1000, 100, 10, 1];
  const added = amounts.reduce((total, amount) => total + amount, 0);
  const runId = generateTestId();
  const { id: accountId } = await createAccountViaAPI(request, {
    name: `Dashboard wallet ${runId}`,
    type: 'bank_account',
    balance: 100000,
  });

  const otherCategory = `Dashboard small expense ${runId}`;
  for (const amount of amounts) {
    const name = amount === 1 ? otherCategory : `Dashboard expense ${amount} ${runId}`;
    const { id: categoryId } = await createCategoryViaAPI(request, { name, type: 'expense' });
    await createTransactionViaAPI(request, {
      type: 'expense',
      amount,
      accountId,
      categoryId,
      description: name,
      date,
    });
  }

  await dashboardPage.gotoDashboard();
  const spending = page.getByTestId('spending-chart');
  const other = spending.getByTestId('dashboard-spending-other');
  const breakdown = spending.getByRole('list', { name: 'Categories included in Other' });

  await expect(other).toBeVisible();
  await other.focus();
  await other.press('Enter');
  await expect(breakdown.getByRole('listitem').filter({ hasText: otherCategory })).toContainText(
    'Rp1'
  );
  await expect(other).toBeFocused();
  await other.press('Space');
  await expect(breakdown).toBeHidden();

  const recent = page.getByTestId('recent-transactions');
  await expect(recent.getByRole('listitem').first().getByRole('article')).toBeVisible();
  const total = await dashboardPage.getTotalExpenses();
  expect(total).toBeCloseTo(before + added, 2);

  await recent.getByRole('link', { name: 'View all transactions' }).click();
  await expect(page).toHaveURL(/\/transactions/);
  const homeName = testInfo.project.name === 'mobile-chrome' ? 'Home' : 'Dashboard';
  await page.getByRole('navigation').getByRole('link', { name: homeName, exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  expect(await dashboardPage.getTotalExpenses()).toBe(total);
  await page.reload();
  expect(await dashboardPage.getTotalExpenses()).toBe(total);
});
