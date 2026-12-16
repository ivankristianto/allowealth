import { createAccountViaAPI, generateTestId } from '../helpers';
import { expect, test } from './test.fixture';

test('transaction controls stay named after navigation and date changes @mobile', async ({
  page,
}) => {
  await page.goto('/accounts');
  await page.locator('a[href="/transactions"]:visible').first().click();
  const income = page.getByRole('button', { name: 'Income', exact: true });
  await income.press('Enter');
  await expect(income).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-open-transaction-drawer]:visible').first().press('Enter');
  const drawer = page.locator('#transaction-drawer');
  await expect(drawer).toBeVisible();
  const form = drawer.locator('form[data-transaction-form]:visible');
  const date = form.locator('[data-date-custom]');
  const custom = form.locator('[data-date-pick=custom]');
  await expect(date).toHaveAccessibleName('Date Other');
  await expect(custom).not.toHaveAttribute('aria-pressed');
  await form.getByRole('button', { name: 'Yesterday', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(date).toBeFocused();
  const value = '2025-01-01';
  await date.fill(value);
  await expect(date).toHaveAccessibleName('Date 01 Jan');
  await expect(custom).not.toHaveAttribute('aria-pressed');
  await expect(form.locator('input[name=transaction_date]')).toHaveValue(value);
  await expect(form.getByRole('button', { name: 'Today', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false'
  );

  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await page.locator('[data-open-transaction-drawer]:visible').first().press('Enter');
  await expect(date).toHaveAccessibleName('Date Other');
  await expect(custom).not.toHaveAttribute('aria-pressed');
});

test('account and CSV controls retain their visible names', async ({ page, request }) => {
  const name = `Accessible account ${generateTestId()}`;
  const account = await createAccountViaAPI(request, { name, type: 'cash', balance: 1234500 });
  await page.goto('/accounts');
  const owner = page.getByRole('button', { name: /All Accounts, filter by account owner/i });
  await owner.press('Enter');
  await expect(page.getByRole('menu', { name: 'Account owner options' })).toBeVisible();
  await page.keyboard.press('Escape');

  const row = page.locator(`[data-account-id="${account.id}"]`);
  const balance = await row.getByTestId('account-balance').innerText();
  const open = row.locator('[data-account-open]');
  await expect(open).toHaveAccessibleName(new RegExp(RegExp.escape(name)));
  await expect(open).toHaveAccessibleName(new RegExp(RegExp.escape(balance)));
  await open.press('Enter');
  await expect(open).toHaveAttribute('aria-expanded', 'true');

  await page.goto('/transactions/import');
  const drop = page.getByRole('button', { name: 'Drop CSV file here or browse' });
  await expect(drop).toHaveAccessibleDescription(/Expected columns: date, type, amount/);
  const chooser = page.waitForEvent('filechooser');
  await drop.press('Enter');
  await (
    await chooser
  ).setFiles({
    name: 'synthetic.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'date,type,amount,currency,category,account,description\n2025-01-01,expense,15000,IDR,Food,Cash,Synthetic preview'
    ),
  });
  await expect(page.locator('#preview-body')).toContainText('Synthetic preview');
});
