import type { Page } from '@playwright/test';
import {
  createAccountViaAPI,
  createCategoryViaAPI,
  createTransactionViaAPI,
  expectReadable,
  generateTestId,
  setBudgetViaAPI,
} from '../helpers';
import { expect, test } from './test.fixture';

const PHONE = { width: 390, height: 664 };
const COMPUTER = { width: 1440, height: 900 };

const today = new Date();
const monthsAgo = (count: number) =>
  new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - count, 11));
const monthName = (count: number, month: 'long' | 'short' = 'long') =>
  monthsAgo(count).toLocaleString('en-US', { month, timeZone: 'UTC' });

async function seedCategoryWithHistory(page: Page) {
  const name = `E2E Past ${generateTestId()}`;
  const { id: categoryId } = await createCategoryViaAPI(page.request, { name, type: 'expense' });
  const { id: accountId } = await createAccountViaAPI(page.request, {
    name,
    type: 'cash',
    balance: 900000,
  });
  await setBudgetViaAPI(
    page.request,
    categoryId,
    90000,
    'IDR',
    today.getUTCMonth() + 1,
    today.getUTCFullYear()
  );
  for (const [count, amount] of [
    [1, 61000],
    [1, 14000],
    [3, 126000],
  ]) {
    await createTransactionViaAPI(page.request, {
      type: 'expense',
      accountId,
      categoryId,
      amount,
      date: monthsAgo(count).toISOString().slice(0, 10),
      description: name,
    });
  }
  return { name, categoryId };
}

const popover = (page: Page) => page.getByRole('dialog', { name: /^E2E Past .* budget$/ });

test('past spending fills the budget field and only Save keeps it', async ({ page }) => {
  await page.setViewportSize(PHONE);
  const { name, categoryId } = await seedCategoryWithHistory(page);
  await page.goto('/budget');
  const row = page.locator(`[data-budget-table-row][data-category-id="${categoryId}"]`);
  await expect(row.locator('[data-budget-last-month]')).toHaveText(
    `Spent in ${monthName(1, 'short')}: Rp75.000`
  );

  const edit = row.getByRole('button', { name: `Edit ${name}` });
  await edit.click();
  const field = page.getByRole('textbox', { name: `${name} budget` });
  await expect(field).toHaveValue('90.000');
  const amounts = popover(page).getByRole('group', { name: 'Past spending' }).getByRole('button');
  await expect(amounts).toHaveText([
    /Average of 3 months\s*Rp67\.000/,
    new RegExp(`${monthName(1)}\\s*Rp75\\.000`),
    new RegExp(`${monthName(2)}\\s*Rp0`),
    new RegExp(`${monthName(3)}\\s*Rp126\\.000`),
  ]);

  await field.fill('');
  await expect(amounts.nth(2)).toHaveAttribute('aria-pressed', 'false');
  await popover(page).getByRole('button', { name: 'Save' }).click();
  await expectReadable(popover(page).getByText('Type an amount first. 0 is fine.'));
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(field).toBeFocused();

  await amounts.nth(0).click();
  await expect(field).toHaveValue('67.000');
  await expect(field).toHaveAttribute('aria-invalid', 'false');
  await expect(amounts.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await popover(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(edit).toBeFocused();
  await expect(edit).toHaveAttribute('data-budget-raw', /^90000(\.0+)?$/);

  await edit.click();
  await amounts.nth(3).click();
  await popover(page).getByRole('button', { name: 'Save' }).click();
  await expect(edit).toHaveAttribute('data-budget-raw', /^126000(\.0+)?$/);
  await expect(edit).toBeFocused();
});

test('a refused save keeps the popover and the typed amount', async ({ page }) => {
  await page.setViewportSize(PHONE);
  const { name } = await seedCategoryWithHistory(page);
  await page.goto('/budget');
  await page.route('**/api/budgets/*', (route) =>
    route.fulfill({
      status: 409,
      json: { success: false, error: { message: 'This budget changed elsewhere' } },
    })
  );
  await page.getByRole('button', { name: `Edit ${name}` }).click();
  const field = page.getByRole('textbox', { name: `${name} budget` });
  await field.fill('123456');
  await field.press('Enter');
  await expectReadable(popover(page).getByText('This budget changed elsewhere'));
  await expect(field).toHaveValue('123.456');
  await expect(popover(page).getByRole('button', { name: 'Save' })).toBeEnabled();

  await field.fill('9'.repeat(16));
  await field.press('Enter');
  await expectReadable(popover(page).getByText('Use 15 digits or fewer.'));
});

test('the table column and the category panel show the same past spending', async ({ page }) => {
  await page.setViewportSize(COMPUTER);
  const { name, categoryId } = await seedCategoryWithHistory(page);
  await page.goto('/budget');
  const row = page.locator(`[data-budget-table-row][data-category-id="${categoryId}"]`);
  await expect(
    page.getByRole('columnheader', { name: `Spent in ${monthName(1, 'short')}` })
  ).toBeVisible();
  await expect(row.getByTestId('budget-last-month')).toHaveText('Rp75.000');
  await expect(row.locator('[data-budget-last-month]')).toBeHidden();

  await row.getByRole('button', { name: `Edit ${name}` }).click();
  const amounts = popover(page).getByRole('group', { name: 'Past spending' });
  const inTable = await amounts.innerText();
  await page.keyboard.press('Escape');
  await row.getByRole('button', { name: /details$/ }).click();
  await page
    .getByRole('complementary', { name })
    .getByRole('button', { name: 'Edit budget' })
    .click();
  expect(await amounts.innerText()).toBe(inTable);
  await page.keyboard.press('Escape');
  await expect(popover(page)).toBeHidden();
  await expect(page.getByRole('complementary', { name })).toBeVisible();
});

test('the popover stays on the screen from the first and the last row', async ({ page }) => {
  for (const viewport of [PHONE, { width: 320, height: 430 }, { width: 1024, height: 600 }]) {
    await page.setViewportSize(viewport);
    await page.goto('/budget');
    const edits = page.getByTestId('budget-table-edit-btn');
    for (const edit of [edits.first(), edits.last()]) {
      await edit.click();
      const box = (await page.locator('[data-budget-edit-popover]').boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
      const save = page.locator('[data-inline-edit-save]');
      await save.scrollIntoViewIfNeeded();
      await expect(save).toBeInViewport({ ratio: 1 });
      await page.keyboard.press('Escape');
    }
  }
});

test('a month without earlier records offers a sentence and no buttons', async ({ page }) => {
  const name = `E2E Past ${generateTestId()}`;
  const { id } = await createCategoryViaAPI(page.request, { name, type: 'expense' });
  await setBudgetViaAPI(page.request, id, 42000, 'IDR', 6, 2001);
  await page.setViewportSize(PHONE);
  await page.goto('/budget?year=2001&month=6');
  const row = page.locator(`[data-budget-table-row][data-category-id="${id}"]`);
  await expect(row.locator('[data-budget-last-month]')).toHaveCount(0);
  await row.getByRole('button', { name: `Edit ${name}` }).click();
  await expect(
    popover(page).getByText('There is no spending from earlier months to show yet.')
  ).toBeVisible();
  await expect(popover(page).getByRole('button')).toHaveText(['Save', 'Cancel']);
});
