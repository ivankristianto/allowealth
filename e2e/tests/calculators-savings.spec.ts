import { expect, test, type Page } from '@playwright/test';

const panel = (page: Page) => page.getByRole('tabpanel', { name: 'Savings Goal' });
const figure = (page: Page) => panel(page).getByTestId('calculator-figure');
const years = (page: Page) => panel(page).getByLabel('Years', { exact: true });
const monthly = (page: Page) => panel(page).getByLabel('You save each month in IDR');
const question = (page: Page, name: string) => panel(page).getByRole('radio', { name });
const reader = (page: Page) =>
  panel(page).getByRole('slider', { name: 'Progress to the target, read by year' });

async function typeGoal(page: Page): Promise<void> {
  await page.goto('/calculators?tab=savings');
  await expect(reader(page)).toHaveAttribute('aria-valuetext', /After 5 years/);
  await panel(page).getByRole('button', { name: 'Reset' }).click();
  const target = panel(page).getByLabel('Target in IDR');
  await expect(target).toBeFocused();
  await target.pressSequentially('12000000');
  await panel(page).getByLabel('Yearly return in percent').fill('0');
}

test('answers how much to save a month and compares two terms', async ({ page }) => {
  await typeGoal(page);
  await expect(monthly(page)).toBeHidden();
  await years(page).fill('1');
  await expect(figure(page)).toHaveText('Rp1.000.000');
  await expect(reader(page)).toHaveAttribute(
    'aria-valuetext',
    /After 1 year, Put in Rp12\.000\.000.*Target Rp12\.000\.000, Reached \w{3} \d{4}/
  );

  await panel(page).getByRole('button', { name: 'Keep to compare' }).click();
  await years(page).fill('2');
  await expect(figure(page)).toHaveText('Rp500.000');
  const comparison = page.getByRole('region', { name: 'Compared with the kept scenario' });
  await expect(comparison).toContainText('-Rp500.000');
  await expect(comparison).toContainText('+1 year');
});

test('answers how long it takes and keeps the values of the other question', async ({ page }) => {
  await typeGoal(page);
  await years(page).fill('3');
  await question(page, 'How much a month').press('ArrowRight');
  await expect(years(page)).toBeHidden();
  await monthly(page).fill('800000');
  await expect(figure(page)).toHaveText('1 year 3 months');

  await question(page, 'How much a month').check({ force: true });
  await expect(years(page)).toHaveValue('3');
  await expect(monthly(page)).toBeHidden();
  await question(page, 'How long').check({ force: true });
  await expect(monthly(page)).toHaveValue('800.000');
  await page.reload();
  await expect(figure(page)).toHaveText('1 year 3 months');
  await expect(years(page)).toHaveValue('3');

  await panel(page).getByRole('button', { name: 'Reset' }).click();
  await expect(question(page, 'How long')).toBeChecked();
  await expect(monthly(page)).toHaveValue('');
});
