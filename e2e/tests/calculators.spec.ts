import { expect, test } from '@playwright/test';

test('validates, calculates and keeps the calculator tab on reload @mobile', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/calculators');
  const principal = page.getByLabel('Principal amount');
  const rate = page.getByLabel('Annual interest');
  const years = page.getByLabel('Time period');
  const calculate = page.getByRole('button', { name: 'Calculate', exact: true });

  await calculate.click();
  await expect(principal).toBeFocused();
  await expect(principal).toHaveAttribute('aria-describedby', 'principal-error');

  await principal.pressSequentially('-100');
  await rate.fill('10');
  await years.fill('2');
  await calculate.click();
  await expect(principal).toBeFocused();
  await expect(principal).toHaveAttribute('aria-invalid', 'true');

  await principal.fill('1e3');
  await calculate.click();
  await expect(principal).toHaveValue('1e3');
  await expect(principal).toBeFocused();

  await principal.fill('100');
  await expect(principal).not.toHaveAttribute('aria-describedby', /.+/);
  await expect(page.locator('#calculator-result-placeholder')).toContainText('Enter a scenario');
  await expect(page.locator('#calculator-status')).toBeEmpty();
  await years.press('Enter');
  await expect(page.getByRole('heading', { name: 'Results' })).toBeFocused();
  await expect(page.locator('#final-balance-card')).toHaveText(/121,00/);
  const schedule = page.getByText('Growth schedule', { exact: true });
  await schedule.focus();
  await schedule.press('Space');
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(3);

  await page.getByRole('tab', { name: 'Compound Interest' }).press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Loan & Mortgage' })).toBeFocused();
  await expect(page).toHaveURL(/tab=loan/);
  await page.reload();
  await expect(page.getByRole('tabpanel', { name: 'Loan & Mortgage' })).toBeVisible();
});

test('resets an interrupted calculation and retries a failed request', async ({ page }) => {
  await page.goto('/calculators');
  const endpoint = '**/api/calculators/compound?*';
  const example = page.getByRole('button', { name: 'Load example' });
  const finalBalance = page.locator('#final-balance-card');
  const requestIntercepted = page.waitForRequest((request) =>
    new URL(request.url()).pathname.endsWith('/calculators/compound')
  );
  const { promise, resolve } = Promise.withResolvers<void>();
  await page.route(
    endpoint,
    async (route) => {
      await promise;
      await route.abort();
    },
    { times: 1 }
  );

  try {
    await example.click();
    await requestIntercepted;
    await expect(page.getByRole('button', { name: 'Calculating…' })).toHaveJSProperty(
      'disabled',
      true
    );
    await page.getByRole('button', { name: 'Reset' }).click();
    await expect(page.getByLabel('Principal amount')).toBeFocused();
    await expect(page.getByLabel('Principal amount')).toHaveValue('');
  } finally {
    resolve();
  }
  await expect(finalBalance).toHaveCount(0);

  await page.route(
    endpoint,
    (route) =>
      route.fulfill({ status: 500, json: { error: { message: 'Calculation unavailable.' } } }),
    { times: 1 }
  );
  await example.click();
  await expect(page.locator('#calculator-error')).toHaveText('Calculation unavailable.');
  await expect(finalBalance).toHaveCount(0);
  await page.getByRole('button', { name: 'Calculate', exact: true }).click();
  await expect(finalBalance).toHaveText(/12\.762\.815,63/);
  await expect(page.locator('#calculator-error')).toBeEmpty();
});
