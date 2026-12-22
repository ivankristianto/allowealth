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

  test('a transfer from an account updates both balances in place', async ({
    request,
    accountsPage,
    page,
  }) => {
    const testId = generateTestId();
    const source = `E2E Transfer From ${testId}`;
    const target = `E2E Transfer To ${testId}`;
    const { id: sourceId } = await createAccountViaAPI(request, {
      name: source,
      type: 'bank_account',
      balance: 1000000,
    });
    await createAccountViaAPI(request, { name: target, type: 'bank_account', balance: 0 });

    await accountsPage.goto();
    await page.evaluate(() => document.body.setAttribute('data-e2e-same-page', ''));
    await accountsPage.openAccountDetails(accountsPage.getAccountItemByName(source));
    await page.locator('[data-account-panel] [data-account-action="transfer"]').click();

    const form = page.getByTestId('transfer-form');
    await expect(form.getByTestId('transfer-from-select')).toHaveValue(sourceId);
    await form.getByTestId('transfer-to-select').selectOption({ label: target });
    await form.getByTestId('transfer-amount-input').fill('250000');
    await form.getByTestId('transfer-submit-btn').click();

    const balance = (name: string) =>
      accountsPage.getAccountItemByName(name).getByTestId('account-balance');
    await expect(balance(target)).toHaveText(/250\.000/);
    await expect(balance(source)).toHaveText(/750\.000/);
    await expect(page.locator('body[data-e2e-same-page]')).toHaveCount(1);
  });

  test('an exchange to another currency moves each balance by its own amount', async ({
    request,
    accountsPage,
    page,
  }) => {
    const testId = generateTestId();
    const source = `E2E Dollars ${testId}`;
    const target = `E2E Rupiah ${testId}`;
    await createAccountViaAPI(request, {
      name: source,
      type: 'bank_account',
      balance: 2500,
      currency: 'USD',
    });
    await createAccountViaAPI(request, { name: target, type: 'bank_account', balance: 0 });

    await accountsPage.goto();
    await accountsPage.openAccountDetails(accountsPage.getAccountItemByName(source));
    await page.locator('[data-account-panel] [data-account-action="transfer"]').click();

    const form = page.getByTestId('transfer-form');
    await expect(form.getByTestId('transfer-received')).toBeHidden();
    await form.getByTestId('transfer-to-select').selectOption({ label: target });
    await form.getByTestId('transfer-amount-input').fill('1000');
    await form.getByTestId('transfer-to-amount-input').fill('16300000');
    await expect(form.getByTestId('transfer-rate')).toContainText('1 USD = 16.300 IDR');
    await form.getByTestId('transfer-submit-btn').click();

    const balance = (name: string) =>
      accountsPage.getAccountItemByName(name).getByTestId('account-balance');
    await expect(balance(target)).toHaveText(/16\.300\.000/);
    await expect(balance(source)).toHaveText(/1,500/);
  });

  test('an account added in place can start a transfer', async ({ accountsPage, page }) => {
    const name = `E2E New Source ${generateTestId()}`;
    await accountsPage.goto();
    await accountsPage.createAccount({
      name,
      type: 'bank_account',
      currency: 'IDR',
      initialBalance: 100000,
    });

    await accountsPage.openAccountDetails(accountsPage.getAccountItemByName(name));
    await page.locator('[data-account-panel] [data-account-action="transfer"]').click();
    const from = page.getByTestId('transfer-form').getByTestId('transfer-from-select');
    await expect(from.locator('option:checked')).toHaveText(name);
  });
});
