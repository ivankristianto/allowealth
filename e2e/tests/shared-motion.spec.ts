import { expect, test } from './test.fixture';
import { createAccountViaAPI, createCategoryViaAPI, generateTestId } from '../helpers';

test('adding a transaction supports keyboard dismissal of the success toast', async ({
  page,
  request,
  addTransactionPage,
}) => {
  const id = generateTestId();
  const category = await createCategoryViaAPI(request, {
    name: `Motion category ${id}`,
    type: 'expense',
  });
  const account = await createAccountViaAPI(request, {
    name: `Motion account ${id}`,
    type: 'cash',
    balance: 1000000,
  });
  await addTransactionPage.gotoAddTransaction('expense');
  await addTransactionPage.fillAndSubmit({
    type: 'expense',
    amount: 500,
    categoryName: category.name,
    accountName: account.name,
    description: `Motion receipt ${id}`,
  });

  const drawer = page.locator('#transaction-drawer');
  const toast = page.getByTestId('toast-success').last();
  await expect(toast).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();

  const dismiss = toast.getByRole('button', { name: 'Dismiss notification' });
  let previous = await page.evaluateHandle(() => document.activeElement);
  for (let i = 0; i < 100; i++) {
    if (await dismiss.evaluate((node) => node === document.activeElement)) break;
    await previous.dispose();
    previous = await page.evaluateHandle(() => document.activeElement);
    await page.keyboard.press('Tab');
  }
  await expect(dismiss).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(toast).toBeHidden();
  await expect.poll(() => previous.evaluate((node) => node === document.activeElement)).toBe(true);
  await previous.dispose();

  await page.goto(`/transactions?search=${encodeURIComponent(`Motion receipt ${id}`)}`);
  await expect(
    page.locator('[data-row-title]').filter({ hasText: `Motion receipt ${id}` })
  ).toBeVisible();
});
