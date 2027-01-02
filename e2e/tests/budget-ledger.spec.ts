import { test, expect } from './test.fixture';
import {
  createAccountViaAPI,
  createCategoryViaAPI,
  createTransactionViaAPI,
  generateTestId,
  MONTHS_BEFORE_E2E_SEED,
  setBudgetViaAPI,
} from '../helpers';

test('the ledger keeps amounts, review filters and focus in sync across month changes', async ({
  page,
}) => {
  const today = new Date();
  const selected = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - MONTHS_BEFORE_E2E_SEED, 14)
  );
  const previous = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - MONTHS_BEFORE_E2E_SEED - 1, 14)
  );
  const year = selected.getUTCFullYear();
  const month = selected.getUTCMonth() + 1;
  const name = `E2E Allowance ${generateTestId()}`;
  const { id: categoryId } = await createCategoryViaAPI(page.request, { name, type: 'expense' });
  const { id: accountId } = await createAccountViaAPI(page.request, {
    name,
    type: 'cash',
    balance: 500000,
  });
  await setBudgetViaAPI(
    page.request,
    categoryId,
    100000,
    'IDR',
    previous.getUTCMonth() + 1,
    previous.getUTCFullYear()
  );
  await setBudgetViaAPI(page.request, categoryId, 40000, 'IDR', month, year);
  const { id: transactionId } = await createTransactionViaAPI(page.request, {
    type: 'expense',
    accountId,
    categoryId,
    amount: 100000,
    date: selected.toISOString().slice(0, 10),
    description: name,
  });
  await createTransactionViaAPI(page.request, {
    type: 'expense',
    accountId,
    categoryId,
    amount: 50000,
    date: selected.toISOString().slice(0, 10),
    description: `${name} second purchase`,
  });

  await page.addInitScript(() => localStorage.setItem('budget-view-mode', 'card'));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/budget?year=${year}&month=${month}`);
  const table = page.getByRole('table', { name: /Monthly category budgets/ });
  const row = table.locator(`[data-testid="budget-table-row"][data-category-id="${categoryId}"]`);
  await expect(row.locator('[data-budget-balance]')).toHaveText('Rp110.000');
  await expect(row).toContainText('Overspent');
  await expect(row.locator('[data-budget-share]')).toHaveText('100% share');
  await expect(page.locator('#budget-advice-container')).toContainText(name);
  await expect(page.getByRole('link', { name: 'Review spending' })).toHaveAttribute(
    'href',
    `/transactions?month=${String(month).padStart(2, '0')}-${year}`
  );
  await page.getByRole('link', { name: 'Review spending' }).click();
  await expect(page).toHaveURL(
    new RegExp(`/transactions\\?month=${String(month).padStart(2, '0')}-${year}$`)
  );
  await expect(page.locator(`[data-transaction-id="${transactionId}"]`)).toBeVisible();
  await page.goBack();

  await page.getByRole('button', { name: 'All shares' }).click();
  await expect(page.getByRole('dialog', { name: 'Allocation shares' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('dialog', { name: 'Allocation shares' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'All shares' })).toBeFocused();
  await expect(page).toHaveURL(new RegExp(`/budget\\?year=${year}&month=${month}$`));

  await page.route('**/api/reports/category-drilldown?*', (route) => {
    const url = new URL(route.request().url());
    url.searchParams.set('limit', '1');
    return route.continue({ url: url.href });
  });
  const detailsButton = row.getByRole('button', { name: /details/ });
  await detailsButton.click();
  const details = page.locator('[data-category-drilldown-content]');
  await expect(details).toContainText('375% used');
  await expect(details).toContainText('Rp110.000 over');
  await expect(details.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
  await details.getByRole('button', { name: 'Last page' }).press('Enter');
  await expect(
    details.getByRole('navigation', { name: 'Category transactions, page 2 of 2' })
  ).toBeVisible();
  await expect(details.getByRole('button', { name: 'Last page' })).toBeDisabled();
  await expect(details.getByRole('button', { name: 'Previous page' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(detailsButton).toBeFocused();

  await page.goto('/budget?year=2000&month=1');
  await expect(page.getByText('No budgets set')).toBeVisible();
  await expect(page.getByText('No matching categories')).toBeHidden();
  await page.getByRole('searchbox', { name: 'Filter budgets by category name' }).fill('missing');
  await expect(page.getByText('No matching categories')).toBeVisible();
  await expect(page.getByText('No budgets set')).toBeHidden();
  await page.goBack();

  await page.locator('[data-budget-review] > summary').click();
  await page.getByRole('button', { name: 'Show overspent only' }).click();
  const edit = row.getByRole('button', { name: `Edit ${name}` });
  await edit.focus();
  await page.keyboard.press('Enter');
  const amount = page.getByRole('textbox', { name: 'Budget amount' });
  await expect(amount).toBeFocused();
  await amount.fill('200000');
  await amount.press('Enter');

  await expect(page.locator('[data-budget-total-balance]')).toHaveText('Rp50.000');
  await expect(page.locator('#budget-advice-container')).not.toContainText(name);
  await expect(page.getByText('No matching categories')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show all', exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Show all', exact: true }).click();
  await expect(row).toContainText('Remaining');

  await page.getByRole('button', { name: 'Previous period' }).click();
  await expect(page.locator('[data-budget-total-allocated]')).toHaveText('of Rp100.000');
  await expect(page.locator('#budget-advice-container')).not.toContainText(name);
  await page.getByRole('button', { name: 'Next period' }).click();
  await expect(page.locator('[data-budget-total-allocated]')).toHaveText('of Rp200.000');
  await page.reload();
  await expect(row.locator('[data-budget-balance]')).toHaveText('Rp50.000');

  await page.setViewportSize({ width: 768, height: 1024 });
  const nextName = `E2E New ${generateTestId()}`;
  const { id: newCategory } = await createCategoryViaAPI(page.request, {
    name: nextName,
    type: 'expense',
  });
  await page.reload();
  await page.getByRole('button', { name: 'Set new budget' }).click();
  await page.getByRole('combobox', { name: /^Category/ }).selectOption(newCategory);
  await page.getByLabel('Monthly Limit (IDR)').fill('800000');
  await page.getByRole('button', { name: 'Create Budget', exact: true }).click();
  const newRow = table.locator(
    `[data-testid="budget-table-row"][data-category-id="${newCategory}"]`
  );
  await expect(newRow.locator('[data-budget-share]')).toHaveText('80% share');
  await expect(row.locator('[data-budget-share]')).toHaveText('20% share');
  await page.getByRole('button', { name: 'Set new budget' }).click();
  await expect(page.getByRole('option', { name: `${nextName} (already set)` })).toBeDisabled();
  await page.keyboard.press('Escape');
});
