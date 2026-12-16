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
});
