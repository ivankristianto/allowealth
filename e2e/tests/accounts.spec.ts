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

  test('a folded note survives a refused save and starts closed the next time', async ({
    request,
    accountsPage,
    page,
  }) => {
    const name = `E2E Note ${generateTestId()}`;
    const note = `Counted by hand ${generateTestId()}`;
    const { id } = await createAccountViaAPI(request, { name, type: 'bank_account', balance: 100 });
    await accountsPage.goto();
    await accountsPage.openAccountDetails(accountsPage.getAccountItemByName(name));
    const update = page.locator('[data-account-panel] [data-account-action="update"]');
    const fold = page.getByTestId('update-value-note');
    const control = fold.locator('summary');
    const input = page.getByTestId('update-value-notes-input');
    const save = page.getByTestId('update-value-submit-btn');

    await update.click();
    await expect(input).toBeHidden();
    await control.click();
    await expect(input).toBeFocused();
    await input.fill(note);
    await control.click();
    await expect(input).toBeHidden();
    await expect(control.getByText('Note added')).toBeVisible();

    await page.getByTestId('update-value-balance-input').fill('275');
    const reason = 'This note was refused.';
    await page.route(
      `**/api/accounts/${id}/balance`,
      (route) =>
        route.fulfill({
          status: 400,
          json: { success: false, error: { details: [{ path: ['notes'], message: reason }] } },
        }),
      { times: 1 }
    );
    await save.click();
    await expect(fold.getByText(reason)).toBeVisible();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue(note);

    await control.click();
    const saved = page.waitForResponse(`**/api/accounts/${id}/balance`);
    await save.click();
    const response = await saved;
    expect(response.ok()).toBe(true);
    expect(response.request().postDataJSON()).toMatchObject({ balance: '275', notes: note });
    await expect(page.getByTestId('account-update-value-modal').locator('dialog')).toBeHidden();

    await update.click();
    await expect(input).toBeHidden();
    await expect(control.getByText('Add a note')).toBeVisible();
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

  test('a mistyped transfer can be corrected and deleted from the account timeline', async ({
    request,
    page,
  }) => {
    const testId = generateTestId();
    const source = await createAccountViaAPI(request, {
      name: `E2E Fix From ${testId}`,
      type: 'bank_account',
      balance: 1000000,
    });
    const target = await createAccountViaAPI(request, {
      name: `E2E Fix To ${testId}`,
      type: 'bank_account',
      balance: 0,
    });
    const balances = async () => {
      const response = await request.get('/api/accounts');
      const { data } = (await response.json()) as { data: Array<{ id: string; balance: string }> };
      return [source.id, target.id].map((id) =>
        Number(data.find((account) => account.id === id)?.balance)
      );
    };

    await page.goto(`/accounts/${source.id}`);
    await page.evaluate(
      (detail) => document.dispatchEvent(new CustomEvent('open-transaction-drawer', { detail })),
      { type: 'transfer', fromAccountId: source.id, toAccountId: target.id }
    );
    const form = page.getByTestId('transfer-form');
    await expect(form.getByTestId('transfer-to-select')).toHaveValue(target.id);
    await form.getByTestId('transfer-amount-input').fill('250000');
    await form.getByTestId('transfer-submit-btn').click();
    await expect.poll(balances).toEqual([750000, 250000]);

    const row = page.locator('#transaction-list [data-row-open]').first();
    const details = page.locator('[data-row-details]:visible');
    await row.click();
    await details.locator('[data-sheet-edit]').click();
    await expect(form.getByTestId('transfer-amount-input')).toHaveValue(/250/);
    await form.getByTestId('transfer-amount-input').fill('25000');
    await form.getByTestId('transfer-submit-btn').click();
    await expect.poll(balances).toEqual([975000, 25000]);

    await expect(row).toContainText('25.000');
    await row.click();
    await details.locator('[data-sheet-delete]').click();
    const dialog = page.locator('#delete-dialog');
    await expect(dialog).toContainText(`E2E Fix From ${testId}`);
    await expect(dialog).toContainText(`E2E Fix To ${testId}`);
    await dialog.getByTestId('confirm-delete-btn').click();
    await expect.poll(balances).toEqual([1000000, 0]);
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
