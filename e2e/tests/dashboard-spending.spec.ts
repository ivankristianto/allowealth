import { test, expect } from './test.fixture';

test('aligns the dashboard summaries and reveals Other from the keyboard', async ({
  page,
  dashboardPage,
}) => {
  await page.setViewportSize({ width: 1235, height: 900 });
  await dashboardPage.gotoDashboard();

  const month = page.getByRole('region', { name: 'This Month' });
  const spending = page.getByRole('region', { name: 'Top Spending' });
  const other = spending.locator('summary');

  async function expectAlignedCards() {
    const [left, right] = await Promise.all([month.boundingBox(), spending.boundingBox()]);
    expect(left).not.toBeNull();
    expect(right).not.toBeNull();
    expect(left!.y).toBeCloseTo(right!.y, 1);
    expect(left!.width).toBeCloseTo(right!.width, 1);
    expect(left!.height).toBeCloseTo(right!.height, 1);
  }

  await expect(month).toBeVisible();
  await expectAlignedCards();
  await other.focus();
  await other.press('Enter');
  const breakdown = spending.getByRole('list', { name: 'Categories included in Other' });
  await expect(breakdown).toBeVisible();
  await expect(breakdown.getByRole('listitem').first()).toContainText(/Rp[\d.]+/);
  await expect(other).toBeFocused();
  await expectAlignedCards();

  await other.press('Space');
  await expect(breakdown).toBeHidden();
  await expectAlignedCards();
});

test('keeps dashboard figures after using mobile navigation and refreshing @mobile', async ({
  page,
  dashboardPage,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await dashboardPage.gotoDashboard();

  const month = page.getByRole('region', { name: 'This Month' });
  const spending = page.getByRole('region', { name: 'Top Spending' });
  await expect(month).toBeVisible();
  await expect(spending).toBeVisible();
  const amount = await dashboardPage.getTotalExpenses();
  expect(amount).toBeGreaterThan(0);
  await expect(page.getByTestId('recent-transactions')).toBeAttached();

  await page.getByRole('link', { name: 'Activity', exact: true }).click();
  await expect(page).toHaveURL(/\/transactions/);
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await page.reload();
  expect(await dashboardPage.getTotalExpenses()).toBe(amount);
});
