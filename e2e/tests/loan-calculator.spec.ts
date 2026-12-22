import { test, expect, type Page } from '@playwright/test';
import { loan } from '../../src/lib/calculators/loan';
import { formatMoneyString } from '../../src/lib/fire/format';

function trackLeaks(page: Page) {
  const leaked: string[] = [];
  page.on('request', (request) => {
    const payload = [request.url(), request.postData(), request.headers().referer].join(' ');
    if (/12\D{0,3}345\D{0,3}678|2\D{0,3}000\D{0,3}000|600\D{0,3}000\D{0,3}000/.test(payload))
      leaked.push(request.resourceType());
  });
  return leaked;
}

const money = (value: string) => formatMoneyString(value, 'IDR');
const amount = '600000000';

test('compares a mortgage with a rate reset and extra payments @mobile', async ({ page }) => {
  const leaked = trackLeaks(page);
  await page.goto('/calculators?tab=loan');
  const panel = page.locator('[data-calculator="loan"]');
  await panel.getByRole('button', { name: 'Add rate change' }).click();
  const change = panel.getByRole('group', { name: 'Rate change 1', exact: true });
  const years = change.getByLabel('Years, Rate change 1');
  await years.fill('15');
  await change.getByLabel('New yearly rate in percent').fill('11');
  await expect(change).toContainText('before the loan ends');
  await years.fill('3');
  await panel.getByRole('button', { name: 'Keep to compare' }).click();
  await panel.getByText('Extra payments', { exact: true }).click();
  await panel.getByLabel('Extra each month').fill('1000000');
  await panel.getByRole('button', { name: 'Add one-off payment' }).click();
  const payment = panel.getByRole('group', { name: 'One-off payment 1', exact: true });
  await payment.getByLabel('Months, One-off payment 1').fill('12');
  await payment.getByLabel('One-off amount').fill('2000000');
  await page.reload();
  const result = loan({
    amount,
    months: 180,
    method: 'annuity',
    ratePeriods: [
      { months: 36, annualRate: '4' },
      { months: 144, annualRate: '11' },
    ],
    extraMonthly: '1000000',
    extraPayments: [{ month: 12, amount: '2000000' }],
  });
  await expect(panel.getByTestId('calculator-figure')).toHaveText(
    money(result.monthly[0]!.payment)
  );
  await expect(panel).toContainText(money(result.interestSaved));
  await expect(panel).toContainText(money(result.payments[1]!.payment));
  await expect(
    panel.getByRole('region', { name: 'Compared with the kept scenario' })
  ).toContainText(money(result.baseline.totalInterest));

  await expect(page).toHaveURL(/\/calculators\?tab=loan$/);
  expect(leaked).toEqual([]);
  await expect(years).toHaveValue('3');
  await expect(payment.getByLabel('One-off amount')).toHaveValue('2.000.000');
  await expect(panel).toContainText(money(result.totalInterest));
  const annual = panel.getByRole('table', { name: 'Yearly table' });
  await expect(annual.getByRole('row')).toHaveCount(result.yearly.length + 1);
  await expect(annual.getByRole('row').last()).toContainText(money(result.yearly.at(-1)!.payment));
  await expect(panel.locator('[data-calc-table="monthly"] tbody tr')).toHaveCount(0);
  await expect(panel.getByRole('table', { name: 'Monthly schedule' })).toHaveCount(0);
  await panel.getByRole('button', { name: 'Monthly schedule' }).click();
  const rows = panel.getByRole('table', { name: 'Monthly schedule' }).getByRole('row');
  await expect(rows).toHaveCount(result.payoffMonth + 1);
  await expect(rows.last()).toContainText(money(result.monthly.at(-1)!.payment));
  await panel.getByRole('button', { name: 'Monthly schedule' }).click();
  await expect(panel.locator('[data-calc-table="monthly"] tbody tr')).toHaveCount(0);
  await expect(panel.getByRole('table', { name: 'Monthly schedule' })).toHaveCount(0);
  await panel.getByRole('button', { name: 'Remove rate change' }).click();
  await expect(change).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Add rate change' })).toBeFocused();
});

test('flat interest uses original principal and copies only loan accounts privately', async ({
  page,
}) => {
  await page.route('**/api/accounts?currency=*', (route) =>
    route.fulfill({
      json: {
        data: [
          { name: 'Vehicle', type: 'loan', account_class: 'debt', balance: '12345678' },
          { name: 'Card', type: 'credit_card', account_class: 'debt', balance: '999' },
        ],
      },
    })
  );
  const leaked = trackLeaks(page);
  await page.goto('/calculators?tab=loan');
  const panel = page.locator('[data-calculator="loan"]');
  await panel.getByLabel('How the bank quotes it').selectOption('flat');
  await panel.getByLabel('Years', { exact: true }).fill('3');
  await panel.getByRole('button', { name: 'Use an account balance' }).click();
  await expect(panel.getByRole('menuitem')).toHaveCount(1);
  await panel.getByRole('menuitem', { name: 'Vehicle' }).click();
  const result = loan({
    amount: '12345678',
    months: 36,
    method: 'flat',
    ratePeriods: [{ months: 36, annualRate: '4' }],
  });
  await expect(panel.getByTestId('calculator-figure')).toHaveText(
    money(result.monthly[0]!.payment)
  );
  await expect(panel).toContainText(money(result.totalInterest));
  await page.reload();
  await expect(panel.getByLabel('Loan amount')).toHaveValue('12.345.678');
  await expect(page).toHaveURL(/\/calculators\?tab=loan$/);
  expect(leaked).toEqual([]);
});

test('names, restores and renumbers rate changes, then focuses the next row', async ({ page }) => {
  await page.goto('/calculators?tab=loan');
  const add = page.getByRole('button', { name: 'Add rate change' });
  await add.click();
  await expect(page.getByTestId('calculator-figure')).toBeVisible();
  await expect(page.getByTestId('calculator-example')).toBeHidden();
  await page.getByLabel('Years, Rate change 1').fill('3');
  await page.getByLabel('New yearly rate in percent, Rate change 1').fill('11');
  await add.click();
  await page.getByLabel('Years, Rate change 2').fill('6');
  await page.getByLabel('New yearly rate in percent, Rate change 2').fill('1234');
  await page.reload();
  await expect(page.getByText('Rate change 2', { exact: true })).toBeVisible();
  await expect(page.getByLabel('New yearly rate in percent, Rate change 1')).toHaveValue('11');
  await expect(page.getByLabel('Years, Rate change 2')).toHaveValue('6');
  await expect(page.getByText('Enter the new yearly rate.')).toBeVisible();
  await page.getByRole('button', { name: 'Remove rate change 1' }).click();
  await expect(page.getByLabel('Years, Rate change 1')).toBeFocused();
  await expect(page.getByLabel('Years, Rate change 1')).toHaveValue('6');
  await expect(page.getByRole('button', { name: 'Remove rate change 2' })).toHaveCount(0);
});

test('opens extra payments when shortening the loan invalidates a one-off', async ({ page }) => {
  await page.goto('/calculators?tab=loan');
  const toggle = page.getByText('Extra payments', { exact: true });
  await toggle.click();
  await page.getByRole('button', { name: 'Add one-off payment' }).click();
  await expect(page.getByTestId('calculator-figure')).toBeVisible();
  await page.getByLabel('Years, One-off payment 1').fill('12');
  await page.getByLabel('One-off amount').fill('900');
  await expect(page.getByTestId('calculator-example')).toBeHidden();
  await toggle.click();
  await page.getByLabel('Years', { exact: true }).fill('10');
  await expect(page.getByText('Choose a payment month within the loan term.')).toBeVisible();
});

test('explains when there is no loan account to copy', async ({ page }) => {
  await page.route('**/api/accounts?currency=*', (route) =>
    route.fulfill({
      json: { data: [{ type: 'credit_card', account_class: 'debt', balance: '500' }] },
    })
  );
  await page.goto('/calculators?tab=loan');
  await page.getByRole('button', { name: 'Use an account balance' }).click();
  await expect(page.getByText('No loan account in IDR has a balance to copy.')).toBeVisible();
  await expect(page.getByRole('menuitem')).toHaveCount(0);
});

test('later loan rates share the inclusive yearly rate limits', async ({ page }) => {
  await page.goto('/calculators?tab=loan');
  await page.getByRole('button', { name: 'Add rate change' }).click();
  await page.getByLabel('Years, Rate change 1').fill('3');
  const field = page.getByLabel('New yearly rate in percent, Rate change 1');
  await field.fill('100.0001');
  await expect(
    page.getByRole('alert').filter({ hasText: 'Type a rate from 0 to 100' })
  ).toBeVisible();
  for (const rate of ['100', '0']) {
    await field.fill(rate);
    await expect(field).toHaveAttribute('aria-invalid', 'false');
    await expect(page.getByTestId('calculator-figure')).toBeVisible();
  }
});
