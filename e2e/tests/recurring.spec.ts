import { test, expect } from './test.fixture';
import { createAccountViaAPI, createCategoryViaAPI, generateTestId } from '../helpers';

test.describe('Recurring transactions', () => {
  test('create a template and confirm its pending occurrence', async ({ page, request }) => {
    const id = generateTestId();
    const templateName = `E2E Recurring ${id}`;
    const categoryName = `E2E Bills ${id}`;
    const accountName = `E2E Recurring Account ${id}`;
    await createCategoryViaAPI(request, { name: categoryName, type: 'expense' });
    await createAccountViaAPI(request, { name: accountName, type: 'cash', balance: 1000000 });

    // Day 1 of the current month is always due, so the occurrence is confirmable on any date.
    const startMonth = new Date().toISOString().slice(0, 7);

    // An old link that asks for All lands on the Income tab
    await page.goto('/recurring?type=all');
    await expect(page.locator('[data-filter-type="all"]')).toHaveCount(0);
    await expect(page.locator('[data-filter-type="income"]')).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await page.click('[data-open-recurring-template]');
    await expect(page.locator('#recurring-template-drawer.drawer-open')).toBeVisible();

    const form = page.locator('#recurring-template-form');
    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'dark';
    });
    const selectedType = form.locator('label:has(input[name="type"]:checked)');
    const surfaceStrong = await form.evaluate((element) =>
      getComputedStyle(element).getPropertyValue('--color-surface-strong').trim()
    );
    const selectedBackground = await form.evaluate((element, color) => {
      const sample = document.createElement('span');
      sample.style.backgroundColor = color;
      element.append(sample);
      const background = getComputedStyle(sample).backgroundColor;
      sample.remove();
      return background;
    }, surfaceStrong);
    const expense = form.getByRole('radio', { name: 'Expense' });
    const income = form.getByRole('radio', { name: 'Income' });
    await expect(expense).toBeChecked();
    await expect(selectedType).toHaveCSS('background-color', selectedBackground);
    await expense.focus();
    await page.keyboard.press('ArrowRight');
    await expect(income).toBeChecked();
    await expect(selectedType).toHaveCSS('background-color', selectedBackground);
    await page.keyboard.press('ArrowLeft');
    await expect(expense).toBeChecked();

    await form.locator('input[name="name"]').fill(templateName);
    await form.locator('input[name="amount"]').fill('123456');
    await form.locator('select[name="category_id"]').selectOption({ label: categoryName });
    await form.locator('select[name="account_id"]').selectOption({ label: accountName });
    await form.locator('select[name="day_of_month"]').selectOption('1');
    await form.locator('input[name="start_month"]').fill(startMonth);
    await form.locator('button[type="submit"]').click();

    await expect(page.locator('#recurring-template-drawer.drawer-open')).toHaveCount(0);
    // Saving an expense from the Income tab opens the Expenses tab, where the new row is
    await expect(page.locator('[data-filter-type="expense"]')).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await expect(page).toHaveURL(/[?&]type=expense/);
    await expect(page.locator('[data-testid="recurring-template-list"]')).toContainText(
      templateName
    );

    await page.getByRole('button', { name: `Actions for ${templateName}` }).click();
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Edit Recurring' })).toBeVisible();
    await expect(expense).toBeChecked();
    await expect(selectedType).toHaveCSS('background-color', selectedBackground);
    await page.keyboard.press('Escape');

    const pendingCard = page
      .locator('[data-testid="recurring-pending-card"]:visible')
      .filter({ hasText: templateName });
    await pendingCard.locator('[data-open-confirm-modal]').click();
    await expect(page.locator('#recurring-confirm-modal[open]')).toBeVisible();
    await page.click('#recurring-confirm-form [data-confirm-submit]');

    await expect(page.locator('#recurring-confirm-modal[open]')).toHaveCount(0);
    await expect(pendingCard).toHaveCount(0);

    await page.goto(`/transactions?type=expense&search=${encodeURIComponent(templateName)}`);
    await expect(page.locator('[data-transaction-card]', { hasText: templateName })).toBeVisible();
  });
});
