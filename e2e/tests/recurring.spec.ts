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

    await page.goto('/recurring?view=templates&type=all');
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
    const expense = form.getByRole('radio', { name: 'Money out' });
    const income = form.getByRole('radio', { name: 'Money in' });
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
    await form.getByText('More: first month, weekly, note').click();
    await form.locator('input[name="start_month"]').fill(startMonth);
    await expect(form.getByTestId('recurring-form-summary')).toContainText(
      'on the 1st, every month'
    );
    await form.locator('button[type="submit"]').click();

    await expect(page.locator('#recurring-template-drawer.drawer-open')).toHaveCount(0);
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

    const row = page
      .locator('[data-testid="recurring-template-row"]:visible')
      .filter({ hasText: templateName });
    const choose = async (action: string) => {
      await row.getByRole('button', { name: `Actions for ${templateName}` }).click();
      await page.getByRole('button', { name: action, exact: true }).click();
    };
    await choose('Pause');
    await expect(row).toContainText('Paused. If you resume, the next payment is');
    await choose('Resume');
    await expect(page.getByTestId('toast-success').last()).toContainText(
      'Resumed. The next payment is'
    );
    await expect(row).not.toContainText('Paused.');

    await page.locator('[data-recurring-view="list"]').click();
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

  test('the four views keep the chosen month, and Back, Forward and old links work', async ({
    page,
  }) => {
    const active = page.locator('[data-recurring-view][aria-current="page"]');
    const open = async (view: string, label: string) => {
      await page.locator(`[data-recurring-view="${view}"]`).click();
      await expect(active).toHaveText(label);
    };
    const month = () => new URL(page.url()).searchParams.get('month');

    await page.goto('/recurring');
    await expect(active).toHaveText('Queue');
    await page.locator('[data-period-nav="prev"]:visible').click();
    await expect.poll(month).not.toBeNull();
    const chosen = month();

    await open('calendar', 'Calendar');
    expect(month()).toBe(chosen);
    await open('templates', 'Templates');
    await open('coverage', 'Coverage');
    await expect(page).toHaveURL(/\/recurring\/forecast/);
    await open('list', 'Queue');
    expect(month()).toBe(chosen);
    await expect(page.locator('#recurring-page')).toHaveAttribute('data-initial-month', chosen!);

    await page.goBack();
    await expect(active).toHaveText('Coverage');
    await page.goBack();
    await expect(active).toHaveText('Templates');
    await page.goForward();
    await expect(active).toHaveText('Coverage');
    await page.reload();
    await expect(active).toHaveText('Coverage');

    await page.goto('/recurring#recurring-schedules');
    await expect(active).toHaveText('Templates');
  });
});
