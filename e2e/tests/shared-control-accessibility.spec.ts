import { test, expect } from './test.fixture';
import {
  createAccountViaAPI,
  createCategoryViaAPI,
  createTransactionViaAPI,
  generateTestId,
  setBudgetViaAPI,
} from '../helpers';

test('the desktop profile menu is named by its visible username and returns keyboard focus', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/budget');
  const trigger = page.locator('[data-profile-button]');
  const name = (await trigger.getByTestId('profile-display-name').innerText()).trim();
  await expect(trigger).toHaveAccessibleName(`${name} profile menu`);
  await expect(page.getByRole('menu', { name: 'User profile menu' })).toHaveCount(0);
  await trigger.focus();
  await page.keyboard.press('Enter');
  const manage = page.getByRole('menuitem', { name: 'Manage account' });
  await expect(manage).toBeFocused();
  await page.keyboard.press('ArrowDown');
  const security = page.getByTestId('profile-menu-security');
  await expect(security).toHaveAccessibleName(await security.innerText());
  await expect(security).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');

  await page.keyboard.press('Enter');
  await security.click();
  await expect(page.getByTestId('settings-heading')).toBeFocused();
  await page.goBack();
  await expect(trigger).toBeFocused();
});

test('transaction controls include their visible signed amounts in compact and desktop layouts', async ({
  page,
}) => {
  const name = `E2E Spoken row ${generateTestId()}`;
  const { id: categoryId } = await createCategoryViaAPI(page.request, { name, type: 'expense' });
  const { id: accountId } = await createAccountViaAPI(page.request, {
    name,
    type: 'cash',
    balance: 250000,
  });
  const { id } = await createTransactionViaAPI(page.request, {
    type: 'expense',
    accountId,
    categoryId,
    amount: 125000,
    description: name,
  });
  await setBudgetViaAPI(page.request, categoryId, 200000);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/transactions');
  const ledgerRow = page.locator(`[data-transaction-id="${id}"] [data-row-open]`);
  const amountText = (await ledgerRow.locator('[data-row-amount]').innerText()).trim();
  await expect(ledgerRow).toHaveAccessibleName(
    new RegExp(amountText.replaceAll('.', '\\.') + '[ ,]')
  );
  await ledgerRow.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-row-panel]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(ledgerRow).toBeFocused();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/budget');
  const details = page.locator(
    `[data-budget-table-row][data-category-id="${categoryId}"] [data-view-details]`
  );
  await details.focus();
  await page.keyboard.press('Enter');
  const drilldownRow = page.locator(
    `[data-category-drilldown-content] [data-transaction-id="${id}"] [data-row-open]`
  );
  await expect(drilldownRow).toHaveAccessibleName(
    new RegExp(amountText.replaceAll('.', '\\.') + '[ ,]')
  );
  await page.keyboard.press('Escape');
  await expect(details).toBeFocused();
});
