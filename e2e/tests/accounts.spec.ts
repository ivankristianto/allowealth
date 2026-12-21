import { expect, test } from './test.fixture';
import { createAccountViaAPI, generateTestId } from '../helpers';

test.describe('Accounts', () => {
  test('create an account', async ({ accountsPage, page }) => {
    const name = `E2E Bank ${generateTestId()}`;

    await accountsPage.goto();
    await accountsPage.createAccount({
      name,
      type: 'bank_account',
      currency: 'IDR',
      initialBalance: 5000000,
    });

    await accountsPage.expectAccountExists(name);
    const row = page.getByTestId('account-item').filter({ hasText: name });
    const balance = await row.getByTestId('account-balance').innerText();
    const open = row.getByTestId('account-row-open');
    await expect(open).toHaveAccessibleName(new RegExp(RegExp.escape(name)));
    await expect(open).toHaveAccessibleName(new RegExp(RegExp.escape(balance)));
  });

  test('rename an account', async ({ request, accountsPage }) => {
    const name = `E2E Rename ${generateTestId()}`;
    const renamed = `${name} renamed`;
    const { id } = await createAccountViaAPI(request, {
      name,
      type: 'bank_account',
      balance: 1000000,
    });

    await accountsPage.goto();
    await accountsPage.editAccount(id, { name: renamed });

    await accountsPage.goto();
    await accountsPage.expectAccountExists(renamed);
  });

  test('a row menu item acts on its own account', async ({ request, accountsPage, page }) => {
    const testId = generateTestId();
    const names = [`E2E Menu A ${testId}`, `E2E Menu B ${testId}`, `E2E Menu C ${testId}`];
    for (const name of names) {
      await createAccountViaAPI(request, { name, type: 'bank_account', balance: 1000000 });
    }

    await accountsPage.goto();
    const row = accountsPage.getAccountItemByName(names[0]);
    await row.hover();
    await row.getByRole('button', { name: `More actions for ${names[0]}` }).click();
    await page.getByRole('menuitem', { name: `Edit ${names[0]} details` }).click();

    const modal = page.locator('dialog#account-form-modal[open]');
    await expect(modal.locator('[name="name"]').first()).toHaveValue(names[0]);
  });
});
