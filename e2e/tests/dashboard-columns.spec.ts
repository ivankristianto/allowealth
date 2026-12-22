import { test, expect } from './test.fixture';
import {
  createAccountViaAPI,
  createCategoryViaAPI,
  createTransactionViaAPI,
  generateTestId,
} from '../helpers';

test('Recent Transactions ends below the accounts and bills column, and stays short when stacked', async ({
  page,
  request,
}, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-chrome', 'the test sets its own viewports');
  const id = generateTestId();
  const category = await createCategoryViaAPI(request, {
    name: `E2E Columns ${id}`,
    type: 'expense',
  });
  const account = await createAccountViaAPI(request, {
    name: `E2E Columns Account ${id}`,
    type: 'cash',
    balance: 1000000,
  });
  for (let index = 0; index < 15; index += 1) {
    await createTransactionViaAPI(request, {
      type: 'expense',
      amount: 1000 + index,
      categoryId: category.id,
      accountId: account.id,
      description: `E2E columns ${index} ${id}`,
    });
  }

  await page.goto('/dashboard');
  const list = page.getByTestId('recent-transactions');
  const rows = list.locator('[data-row-open]').filter({ visible: true });
  const bills = page.getByRole('region', { name: 'Upcoming recurring bills' });
  const bottomOf = async (card: typeof list) => {
    const box = await card.boundingBox();
    if (!box) throw new Error('The card is not rendered');
    return box.y + box.height;
  };

  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    await expect(rows).toHaveCount(14);
    await expect(list.getByText('14 transactions')).toBeVisible();
    expect(await bottomOf(list)).toBeGreaterThan(await bottomOf(bills));
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(rows).toHaveCount(10);
  await expect(list.getByText('10 transactions')).toBeVisible();
});
