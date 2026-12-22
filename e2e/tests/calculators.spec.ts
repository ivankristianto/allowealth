import { expect, test, type Page } from '@playwright/test';

const panel = (page: Page) => page.getByRole('tabpanel');
const figure = (page: Page) => panel(page).getByTestId('calculator-figure');
const amount = (page: Page) => panel(page).getByLabel('Starting amount');
const rate = (page: Page) => panel(page).getByLabel('Yearly rate in percent');
const reader = (page: Page) => page.getByRole('slider', { name: 'Balance by year, read by year' });

async function openCalculators(page: Page): Promise<void> {
  await page.goto('/calculators');
  await expect(reader(page)).toHaveAttribute('aria-valuetext', /After 10 years/);
}

async function typeScenario(page: Page): Promise<void> {
  await panel(page).getByRole('button', { name: 'Reset' }).click();
  await expect(amount(page)).toBeFocused();
  await amount(page).pressSequentially('1000000');
  await rate(page).fill('10');
  await panel(page).getByLabel('Years', { exact: true }).fill('2');
  await panel(page).getByLabel('Interest is added').selectOption('yearly');
}

test('answers while typing, without a request, and survives tabs and a reload @mobile', async ({
  page,
}) => {
  await openCalculators(page);
  await expect(panel(page).getByTestId('calculator-example')).toBeVisible();

  const requests: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/calculators'))
      requests.push(request.url());
  });
  await typeScenario(page);
  await expect(amount(page)).toHaveValue('1.000.000');
  await expect(figure(page)).toHaveText(/1\.210\.000/);
  await expect(figure(page)).toBeInViewport();
  await expect(panel(page).getByTestId('calculator-example')).toBeHidden();

  await rate(page).fill('100');
  await expect(page.getByRole('alert').filter({ hasText: 'below 100' })).toBeVisible();
  await expect(rate(page)).toHaveAttribute('aria-invalid', 'true');
  await rate(page).fill('20');
  await expect(figure(page)).toHaveText(/1\.440\.000/);
  await expect(page).toHaveURL(/principal=1000000&.*rate=20&/);
  expect(requests).toEqual([]);

  await page.getByRole('tab', { name: 'Compound Interest' }).press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Loan & Mortgage' })).toBeFocused();
  await expect(page).toHaveURL(/\/calculators\?tab=loan$/);
  await page.reload();
  await expect(page.getByRole('tabpanel', { name: 'Loan & Mortgage' })).toBeVisible();
  await page.getByRole('tab', { name: 'Compound Interest' }).click();
  await expect(figure(page)).toHaveText(/1\.440\.000/);
  await page.reload();
  await expect(figure(page)).toHaveText(/1\.440\.000/);
});

test('keeps a scenario to compare and reads the chart from the keyboard', async ({ page }) => {
  await openCalculators(page);
  await typeScenario(page);
  await expect(figure(page)).toHaveText(/1\.210\.000/);
  await panel(page).getByRole('button', { name: 'Keep to compare' }).click();
  await rate(page).fill('20');

  const comparison = panel(page).getByRole('region', { name: 'Compared with the kept scenario' });
  await expect(comparison).toContainText('10% a year for 2 years');
  await expect(comparison).toContainText('+Rp230.000');

  await reader(page).focus();
  await reader(page).press('Home');
  await expect(reader(page)).toHaveAttribute(
    'aria-valuetext',
    /After 1 year, Put in Rp1\.000\.000.*Balance Rp1\.200\.000.*Kept Rp1\.100\.000/
  );
  await panel(page).getByRole('button', { name: 'Stop comparing' }).click();
  await expect(comparison).toBeHidden();

  await panel(page).getByRole('button', { name: 'Yearly table' }).press('Enter');
  await expect(panel(page).getByRole('table').getByRole('row')).toHaveCount(4);
});

test('copies an account balance into the form but not into the link', async ({ page, context }) => {
  await page.route('**/api/accounts?currency=*', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: [
          { name: 'Test savings', balance: '7654321', account_class: 'liquid' },
          { name: 'Test card', balance: '999', account_class: 'debt' },
        ],
      },
    })
  );
  await openCalculators(page);
  await panel(page).getByRole('button', { name: 'Use an account balance' }).click();
  await expect(page.getByRole('menuitem')).toHaveCount(1);
  await page.getByRole('menuitem', { name: 'Test savings' }).click();
  await expect(amount(page)).toHaveValue('7.654.321');
  await expect(page).toHaveURL(/principal=account&/);
  expect(page.url()).not.toContain('7654321');

  await page.reload();
  await expect(amount(page)).toHaveValue('7.654.321');

  const elsewhere = await context.newPage();
  await elsewhere.goto(page.url());
  await expect(elsewhere.getByText('This link leaves out an amount')).toBeVisible();
  await expect(amount(elsewhere)).toHaveValue('');
});
