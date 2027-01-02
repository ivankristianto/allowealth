import { test, expect } from './test.fixture';
import {
  createCategoryViaAPI,
  generateTestId,
  MONTHS_BEFORE_E2E_SEED,
  setBudgetViaAPI,
} from '../helpers';

test('a budget row opens beside the list, follows an edit and hands focus back', async ({
  page,
}) => {
  const today = new Date();
  const selected = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - MONTHS_BEFORE_E2E_SEED - 2, 14)
  );
  const year = selected.getUTCFullYear();
  const month = selected.getUTCMonth() + 1;
  const names = ['A', 'B'].map((letter) => `E2E Panel ${letter} ${generateTestId()}`);
  for (const name of names) {
    const { id } = await createCategoryViaAPI(page.request, { name, type: 'expense' });
    await setBudgetViaAPI(page.request, id, 100000, 'IDR', month, year);
  }

  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto(`/budget?year=${year}&month=${month}`);
  await page.getByRole('searchbox', { name: 'Filter budgets by category name' }).fill('E2E Panel');
  const details = (name: string) =>
    page.getByRole('button', { name: new RegExp(`^${name}.*details`) });
  const panel = (name: string) => page.getByRole('complementary', { name });
  await expect(details(names[0])).toHaveAttribute('aria-expanded', 'false');

  await details(names[0]).click();
  await expect(panel(names[0])).toBeFocused();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.keyboard.press('ArrowDown');
  await expect(panel(names[1]).getByRole('heading', { name: names[1] })).toBeVisible();
  await expect(details(names[1])).toHaveAttribute('aria-expanded', 'true');
  await expect(details(names[0])).toHaveAttribute('aria-expanded', 'false');

  const edit = panel(names[1]).getByRole('button', { name: 'Edit budget' });
  await edit.click();
  const amount = page.getByRole('textbox', { name: 'Budget amount' });
  await amount.fill('');
  await amount.press('Enter');
  await expect(page.getByTestId('toast-error')).toContainText('Budget amount is required');
  await amount.fill('250000');
  await amount.press('Enter');
  await expect(panel(names[1])).toContainText('Rp250.000');
  await expect(edit).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(panel(names[1])).toBeHidden();
  await expect(details(names[1])).toBeFocused();
});

test('a long option stops before the select arrow', async ({ page }) => {
  await page.goto('/budget');
  const sort = page.getByRole('combobox', { name: 'Sort budgets' });
  await sort.evaluate((select: HTMLSelectElement) => {
    select.classList.add('px-2');
    select.style.width = '6rem';
    select.options[0].textContent = 'M'.repeat(60);
  });
  const arrowRoom = await sort.evaluate((select) =>
    parseFloat(getComputedStyle(select).paddingRight)
  );
  expect(arrowRoom).toBeGreaterThanOrEqual(28);
  const box = (await sort.boundingBox())!;
  const beyond = { x: box.x + box.width - 14, y: box.y + 8, width: 12, height: box.height - 16 };
  const withText = await page.screenshot({ clip: beyond });
  await sort.evaluate((select: HTMLSelectElement) => (select.options[0].textContent = 'M'));
  expect(withText.equals(await page.screenshot({ clip: beyond }))).toBe(true);
});
