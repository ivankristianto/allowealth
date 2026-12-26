import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { csrfHeaders } from '../helpers/api-helpers';
import { E2E_BASE_URL } from '../helpers/server-url';
import { expect, test } from './test.fixture';

function watchConsole(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(String(error)));
  return errors;
}

async function getJson(page: Page, path: string) {
  const response = await page.request.get(`${E2E_BASE_URL}${path}`);
  expect(response.ok()).toBe(true);
  return (await response.json()).data;
}

test.describe('FIRE settings', () => {
  test('the three sections are reachable from Settings', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/settings');
    for (const [id, heading] of [
      ['fire', 'FIRE plan'],
      ['exchange-rates', 'Exchange rates'],
      ['sinking-funds', 'Sinking funds'],
    ]) {
      await page.goto('/settings');
      await page.getByTestId(`settings-row-${id}`).click();
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    }
  });

  test('the FIRE plan saves and the report follows it', async ({ page }) => {
    const errors = watchConsole(page);
    await page.goto('/settings/fire');
    const original = await getJson(page, '/api/settings/fire');

    await page.getByLabel('Birth year').fill('1984');
    await page.getByLabel('Target FIRE age').fill('55');
    await page.getByLabel('Emergency fund, months').fill('9');
    await page.getByRole('button', { name: 'Save FIRE plan' }).click();
    await expect(page.getByTestId('toast-success').last()).toContainText('FIRE plan saved');
    expect(await getJson(page, '/api/settings/fire')).toMatchObject({
      birth_year: 1984,
      target_fire_age: 55,
      emergency_fund_months: 9,
    });

    await page.goto('/reports/fire');
    await expect(page.locator('[data-sim-target-output]')).toHaveText('Age 55');
    await expect(page.locator('[data-kpi="runway"]')).toContainText('9-month');

    // Values outside what the simulator uses are named on their fields and nothing is saved
    await page.goto('/settings/fire');
    const realReturn = page.getByLabel('Real return');
    const targetAge = page.getByLabel('Target FIRE age');
    const cautious = page.getByLabel('Cautious rate');
    await realReturn.fill('12');
    await targetAge.fill('70');
    await cautious.fill('4.5');
    await page.getByRole('button', { name: 'Save FIRE plan' }).click();
    for (const [field, message] of [
      [realReturn, 'Enter a percentage from 4 to 8, such as 4.5.'],
      [targetAge, 'Enter an age from 45 to 60, or leave it empty.'],
      [cautious, 'The cautious rate must not be above the withdrawal rate.'],
    ] as const) {
      await expect(field).toHaveAttribute('aria-invalid', 'true');
      await expect(field).toHaveAccessibleDescription(new RegExp(message.replace(/[.]/g, '\\.')));
    }
    // Focus lands on the first field that is wrong, in page order
    await expect(targetAge).toBeFocused();
    expect(await getJson(page, '/api/settings/fire')).toMatchObject({
      target_fire_age: 55,
      default_real_return_pct: original.default_real_return_pct,
    });

    // The server refuses the same values when a client skips the form
    const refused = await page.request.put(`${E2E_BASE_URL}/api/settings/fire`, {
      headers: await csrfHeaders(page.request),
      data: { default_real_return_pct: '12' },
    });
    expect(refused.status()).toBe(400);
    const tooCautious = await page.request.put(`${E2E_BASE_URL}/api/settings/fire`, {
      headers: await csrfHeaders(page.request),
      data: { conservative_swr_pct: '9', primary_swr_pct: '4' },
    });
    expect(tooCautious.status()).toBe(400);
    await targetAge.fill('55');
    await cautious.fill(original.conservative_swr_pct);

    // Clearing the birth year stores null and the simulator counts years
    await page.getByLabel('Real return').fill(original.default_real_return_pct);
    await page.getByLabel('Birth year').fill('');
    await page.getByRole('button', { name: 'Save FIRE plan' }).click();
    await expect(page.getByTestId('toast-success').last()).toContainText('FIRE plan saved');
    await page.goto('/reports/fire');
    await expect(page.locator('[data-fire-age-note]')).toContainText('No birth year is set');
    await expect(page.getByLabel('Years from now')).toBeVisible();
    await expect(page.locator('[data-sim-target-label]')).toHaveText(/^Portfolio in \d{4}$/);

    const restored = await page.request.put(`${E2E_BASE_URL}/api/settings/fire`, {
      headers: await csrfHeaders(page.request),
      data: original,
    });
    expect(restored.ok()).toBe(true);
    expect(errors).toEqual([]);
  });

  test('an error the server ties to a field shows under that field', async ({ page }) => {
    await page.goto('/settings/fire');
    const message = 'The cautious rate must not be above the withdrawal rate';
    // What PUT /api/settings/fire answers when the merged record fails; the form's own rule
    // would stop this request, so the answer is supplied here.
    await page.route('**/api/settings/fire', (route) =>
      route.request().method() === 'PUT'
        ? route.fulfill({
            status: 400,
            contentType: 'application/json',
            body: JSON.stringify({
              success: false,
              error: {
                message,
                code: 'VALIDATION_ERROR',
                details: [{ path: ['conservative_swr_pct'], message, code: 'check' }],
              },
            }),
          })
        : route.continue()
    );
    await page.getByRole('button', { name: 'Save FIRE plan' }).click();

    const cautious = page.getByLabel('Cautious rate');
    await expect(cautious).toHaveAttribute('aria-invalid', 'true');
    await expect(cautious).toHaveAccessibleDescription(new RegExp(message));
    await expect(cautious).toBeFocused();
    await expect(page.locator('[data-fire-plan-error]')).toBeHidden();
  });

  test('a sinking fund can be added, changed and deleted', async ({ page }) => {
    const errors = watchConsole(page);
    const name = `E2E Roof Repair ${randomUUID().slice(0, 8)}`;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/settings/sinking-funds');

    await page.getByRole('button', { name: 'Add fund' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add fund' });
    await dialog.getByLabel('Name').fill(name);
    await dialog.getByLabel('Target amount').fill('6000000');
    await dialog.getByLabel('Set aside each month').fill('500000');
    await dialog.getByRole('button', { name: 'Save fund' }).click();

    const row = page.locator('[data-fund-row]', { hasText: name });
    await expect(row).toContainText('of Rp6.000.000');
    await expect(row).toContainText('Rp500.000 a month');

    await page.getByRole('button', { name: `Edit ${name}` }).click();
    const editDialog = page.getByRole('dialog', { name: 'Edit fund' });
    await expect(editDialog.getByLabel('Target amount')).toHaveValue('6.000.000');
    await expect(editDialog.getByLabel('Currency')).toBeDisabled();
    await editDialog.getByLabel('Target amount').fill('8000000');
    await editDialog.getByRole('switch', { name: 'Active' }).uncheck();
    await editDialog.getByRole('button', { name: 'Save fund' }).click();
    await expect(row).toContainText('of Rp8.000.000');
    await expect(row).toContainText('Paused');

    await page.goto('/reports/fire');
    await expect(page.getByTestId('fire-sinking-funds')).not.toContainText(name);

    await page.goto('/settings/sinking-funds');
    await page.getByRole('button', { name: `Delete ${name}` }).click();
    await page.getByTestId('fund-delete-confirm').click();
    await expect(row).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('a category keeps the burn intent chosen in its form', async ({ page }) => {
    const name = `E2E Payroll Saving ${randomUUID().slice(0, 8)}`;
    await page.goto('/budget/categories');
    await page.getByTestId('create-category-btn').click();
    const dialog = page.getByTestId('category-modal');
    await dialog.getByLabel('Name').fill(name);
    await dialog.getByTestId('category-intent-select').selectOption('forced_savings');
    await dialog.getByRole('button', { name: 'Save Category' }).click();
    await expect(page.getByTestId('category-name').filter({ hasText: name })).toBeVisible();

    const categories = await getJson(page, '/api/categories?type=expense');
    const list = Array.isArray(categories) ? categories : categories.categories;
    const created = list.find((category: { name: string }) => category.name === name);
    expect(created).toMatchObject({ intent: 'forced_savings' });

    await page
      .getByTestId('category-item')
      .filter({ hasText: name })
      .getByTestId('category-edit-btn')
      .click();
    await expect(dialog.getByTestId('category-intent-select')).toHaveValue('forced_savings');
  });

  test('an account in a category without a type can be reported as gold', async ({
    page,
    accountsPage,
  }) => {
    const name = `E2E Bullion ${randomUUID().slice(0, 8)}`;
    await page.goto('/accounts');
    await accountsPage.openAddAccountModal();
    const form = page.getByTestId('account-form-modal');
    const category = form.getByTestId('account-category-select');
    const reportAs = form.getByTestId('account-report-as-select');

    await category.selectOption({ label: 'Bank Account' });
    await expect(reportAs).toBeHidden();
    await category.selectOption({ label: 'Commodities & Precious Metals' });
    await expect(reportAs).toBeVisible();
    await reportAs.selectOption('gold');
    await form.getByTestId('account-name-input').fill(name);
    await form.locator('input[name="balance"]').fill('40000000');
    await form.getByTestId('account-submit-btn').click();
    await expect(page.locator('[data-account-row]', { hasText: name }).first()).toBeVisible();

    const accounts = await getJson(page, '/api/accounts');
    const list = Array.isArray(accounts) ? accounts : accounts.accounts;
    expect(list.find((account: { name: string }) => account.name === name)).toMatchObject({
      type: 'gold',
    });

    await page.goto('/reports/fire');
    await expect(page.locator('[data-fire-allocation="asset-class"]')).toContainText('Gold');

    const typeOf = async () => {
      const all = await getJson(page, '/api/accounts');
      const rows = Array.isArray(all) ? all : all.accounts;
      return rows.find((account: { name: string }) => account.name === name).type;
    };
    const openEdit = async () => {
      await page.goto('/accounts');
      const row = page.locator('[data-account-row]', { hasText: name }).first();
      await row.getByTestId('account-row-open').click();
      await page.locator('[data-account-panel] [data-account-action="edit"]').click();
      await expect(form.getByTestId('account-name-input')).toHaveValue(name);
    };

    // A category round trip in one dialog keeps showing the stored type, and saving keeps it
    await openEdit();
    await expect(reportAs).toHaveValue('gold');
    await category.selectOption({ label: 'Bank Account' });
    await expect(reportAs).toBeHidden();
    await category.selectOption({ label: 'Commodities & Precious Metals' });
    await expect(reportAs).toHaveValue('gold');
    await form.getByTestId('account-submit-btn').click();
    await expect(page.locator('dialog#account-form-modal[open]')).toHaveCount(0);
    expect(await typeOf()).toBe('gold');

    // From category clears the type in one save: what the select shows is what is stored
    await openEdit();
    await reportAs.selectOption({ label: 'From category (Other)' });
    await form.getByTestId('account-submit-btn').click();
    await expect(page.locator('dialog#account-form-modal[open]')).toHaveCount(0);
    expect(await typeOf()).toBe('other');
    await openEdit();
    await expect(reportAs).toHaveValue('');
  });

  test('a mistyped exchange rate is explained on its field', async ({ page }) => {
    await page.goto('/settings/exchange-rates');
    const rate = page.getByLabel('IDR for 1 USD');
    await rate.fill('16.250,5');
    await page.getByRole('button', { name: 'Save rate' }).click();

    await expect(rate).toHaveAttribute('aria-invalid', 'true');
    await expect(rate).toHaveAccessibleDescription(
      /Use digits with a dot for decimals, up to 6 of them, such as 16250\.5\./
    );
    await expect(rate).toBeFocused();

    // The error goes as soon as the value is right, without another Save
    await rate.fill('16250,5');
    await expect(rate).toHaveAttribute('aria-invalid', 'true');
    await rate.fill('16250.5');
    await expect(rate).toHaveAttribute('aria-invalid', 'false');
    await expect(page.locator('[data-field-error="rate"]')).toBeHidden();
    await expect(rate).not.toHaveAccessibleDescription(/Use digits/);
    await expect(page.locator('[data-fx-rate-echo]')).toHaveText('1 USD = 16.250,5 IDR');
  });

  test('a target mix splits a deposit and is still there after a reload', async ({ page }) => {
    const errors = watchConsole(page);
    const setTargetMix = async (target_mix: Record<string, number> | null) => {
      const response = await page.request.put(`${E2E_BASE_URL}/api/settings/fire`, {
        headers: await csrfHeaders(page.request),
        data: { target_mix },
      });
      expect(response.ok()).toBe(true);
    };
    await page.goto('/reports/fire');
    const before = (await getJson(page, '/api/settings/fire')).target_mix;
    await setTargetMix(null);

    try {
      await page.reload();
      const card = page.getByTestId('fire-next-deposit');
      const dialog = page.getByRole('dialog', { name: 'Target mix' });
      await card.getByRole('button', { name: 'Set target mix' }).click();
      await dialog.getByLabel('Stocks target, percent').fill('33');
      await dialog.getByLabel('Bonds target, percent').fill('57');
      await dialog.getByRole('button', { name: 'Raise Gold target by 5' }).click();
      await dialog.getByRole('button', { name: 'Save target mix' }).click();
      await expect(dialog.getByRole('alert')).toHaveText('Not saved. The total is 95%, add 5%.');
      await dialog.getByRole('button', { name: 'Raise Gold target by 5' }).click();
      await dialog.getByRole('button', { name: 'Save target mix' }).click();
      await expect(dialog).toBeHidden();
      await expect(card.getByRole('button', { name: 'Change target mix' })).toBeFocused();

      const change = card.getByRole('button', { name: 'Change target mix' });
      const save = dialog.getByRole('button', { name: 'Save target mix' });
      const stocks = dialog.getByLabel('Stocks target, percent');
      const answers: Array<(ok: boolean) => void> = [];
      await page.route('**/api/settings/fire', async (route) => {
        const ok = await new Promise<boolean>((resolve) => answers.push(resolve));
        await (ok ? route.continue() : route.fulfill({ status: 500, json: { success: false } }));
      });
      const saveThenClose = async (stockShare: string, bondShare: string) => {
        await change.click();
        await stocks.fill(stockShare);
        await dialog.getByLabel('Bonds target, percent').fill(bondShare);
        await save.click();
        await expect(stocks).toBeDisabled();
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
        await expect.poll(() => answers.length).toBe(1);
        return answers.pop()!;
      };

      const answerSave = await saveThenClose('30', '60');
      await change.click();
      await expect(stocks).toBeDisabled();
      answerSave(true);
      await expect(dialog).toBeHidden();
      await expect(card.locator('[data-target-row="stock"]')).toContainText('of 30%');

      (await saveThenClose('20', '70'))(false);
      await expect(page.getByTestId('toast-error')).toContainText(
        'The change could not be saved. Try again.'
      );
      await change.click();
      await expect(stocks).toHaveValue('30');
      await page.keyboard.press('Escape');
      await page.unroute('**/api/settings/fire');
      expect(errors.splice(0).every((error) => error.includes('500'))).toBe(true);

      await card.getByLabel(/^Deposit this month/).fill('12345678');
      const parts = card.locator('[data-deposit-share] dd');
      await expect
        .poll(async () =>
          (await parts.allInnerTexts()).reduce(
            (total, text) => total + Number(text.replace(/\D/g, '')),
            0
          )
        )
        .toBe(12_345_678);

      await page.reload();
      await expect(card.locator('[data-target-row="stock"]')).toContainText('of 30%');
      await expect(card.locator('[data-target-row="mutual_fund"]')).toContainText('of 0%');
      expect(errors).toEqual([]);
    } finally {
      await setTargetMix(before);
    }
  });
});
