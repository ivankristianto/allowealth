import { test, expect } from '@playwright/test';
import { completeOnboardingViaAPI, generateTestId, registerUserViaAPI } from '../helpers';

test.describe('Settings navigation', () => {
  test('old profile, security and settings links land on their sections', async ({ page }) => {
    await page.goto('/profile');
    await expect(page).toHaveURL(/\/settings\/profile$/);

    await page.goto('/security?activity_token=missing');
    await expect(page).toHaveURL(/\/settings\/activity\?activity_token=missing$/);
    const activity = page.getByTestId('settings-heading');
    await page.getByTestId('show-all-security-activity').click();
    await expect(page).toHaveURL(/\/settings\/activity$/);
    await expect(activity).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL(/\/settings\/activity\?activity_token=missing$/);
    await expect(activity).toBeFocused();

    await page.goto('/security#recent-activity');
    await expect(page).toHaveURL(/\/settings\/activity$/);

    await page.goto('/settings#members');
    await expect(page).toHaveURL(/\/settings\/members$/);
  });

  test('phone: More restores focus across Back and signs out @mobile', async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, 'Phone layout only');

    await page.context().clearCookies();
    await registerUserViaAPI(page.request, {
      email: `${generateTestId()}@example.com`,
      password: 'SyntheticSettingsPassword123!',
      name: 'Settings Test User',
    });
    await completeOnboardingViaAPI(page.request);
    await page.goto('/accounts');
    await page.getByTestId('mobile-nav-dashboard').click();
    await expect(page).toHaveURL(/\/dashboard$/);
    const more = page.getByTestId('mobile-more');
    const sheet = page.getByTestId('mobile-more-sheet');
    await more.click();
    const profile = sheet.getByTestId('more-profile');
    await expect(profile).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(more).toBeFocused();

    await more.click();
    await page.evaluate(() => history.back());
    await expect(sheet).toBeHidden();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(more).toBeFocused();

    await more.click();
    await sheet.getByTestId('more-security').click();
    const security = page.getByTestId('settings-heading');
    await expect(security).toBeFocused();
    await expect(more).toHaveAttribute('aria-current', 'true');
    await expect(sheet).toBeHidden();
    await page.goBack();
    await expect(more).toBeFocused();
    await page.goForward();
    await expect(security).toBeFocused();

    const backToSettings = page.getByRole('link', { name: 'Back to Settings' });
    await page.keyboard.press('Shift+Tab');
    await expect(backToSettings).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('settings-heading')).toBeFocused();
    await page.goBack();
    await expect(security).toBeFocused();
    await more.click();
    await expect(sheet).toBeVisible();
    await page.evaluate(() => history.back());
    await expect(sheet).toBeHidden();
    await expect(page).toHaveURL(/\/settings\/security$/);
    await more.click();
    await page.keyboard.press('Escape');
    await expect(more).toBeFocused();
    await page.goForward();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByTestId('settings-heading')).toBeFocused();
    await expect(more).toHaveAttribute('aria-current', 'true');

    await page.goBack();
    await page.goBack();
    await expect(page).toHaveURL(/\/dashboard$/);
    await more.click();
    await sheet.getByTestId('more-settings').click();
    await page.getByTestId('settings-row-members').click();
    await expect(page).toHaveURL(/\/settings\/members$/);
    await page.getByTestId('header-back-link').click();
    await expect(page).toHaveURL(/\/settings$/);

    await more.click();
    await profile.click();
    await expect(page).toHaveURL(/\/settings\/profile$/);
    await page.reload();
    await expect(more).toHaveAttribute('aria-current', 'true');
    await more.click();
    await profile.press('Enter');
    await expect(page.getByTestId('settings-heading')).toBeFocused();
    await more.click();
    await sheet.getByTestId('more-sign-out').click();
    await expect(page).toHaveURL(/\/login$/);
  });

  test('desktop: exports the security audit while Settings remains selected', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'Desktop sidebar only');

    await page.goto('/transactions');
    const settings = page.getByTestId('nav-settings');
    await settings.click();
    await expect(settings).toHaveAttribute('aria-current', 'page');
    await page.goBack();
    await expect(settings).toBeFocused();
    await page.goForward();
    await expect(page.getByTestId('settings-heading')).toBeFocused();
    await page.getByTestId('settings-row-activity').click();
    await expect(page.getByTestId('settings-heading')).toBeFocused();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('download-security-audit').click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^security-audit-.*\.csv$/);
    await expect(settings).toHaveAttribute('aria-current', 'location');
  });
});

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test(`detail pages name their parent in a 44px way back at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const accounts = await page.request.get('/api/accounts');
    const [account] = (await accounts.json()).data;

    for (const [path, label, parent] of [
      ['/settings/security', 'Back to Settings', '/settings'],
      [`/accounts/${account.id}`, 'Back to Accounts', '/accounts'],
      ['/transactions/import', 'Back to Transactions', '/transactions'],
      ['/transactions/export', 'Back to Transactions', '/transactions'],
      ['/accounts/categories', 'Back to Accounts', '/accounts'],
      ['/accounts/closed', 'Back to Accounts', '/accounts'],
      ['/accounts/history', 'Back to Accounts', '/accounts'],
      [`/accounts/history/${account.id}`, 'Back to Accounts', '/accounts'],
      ['/budget/history', 'Back to Budget', '/budget'],
      ['/budget/categories', 'Back to Budget', '/budget'],
      ['/reports/income', 'Back to Reports', '/reports'],
      ['/reports/expenses', 'Back to Reports', '/reports'],
      ['/reports/fire', 'Back to Reports', '/reports'],
      ['/reports/members', 'Back to Expense report', '/reports/expenses'],
    ]) {
      await page.goto(path);
      const target = await page.locator('[data-header-back-target]').boundingBox();
      expect(target?.width).toBeGreaterThanOrEqual(44);
      expect(target?.height).toBeGreaterThanOrEqual(44);
      await page.getByRole('link', { name: label, exact: true }).click();
      await expect(page).toHaveURL((url) => url.pathname === parent);
    }
  });
}

test('a long parent name stays on one line inside the header', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/transactions/import');
  const header = page.locator('[data-app-header]');
  const height = (await header.boundingBox())!.height;
  await page.locator('[data-header-back]').evaluate((link) => {
    link.lastChild!.textContent = 'House Renovation in December and January';
  });
  const headerBox = (await header.boundingBox())!;
  const link = (await page.locator('[data-header-back]').boundingBox())!;
  const title = (await header.locator('h1').boundingBox())!;
  expect(headerBox.height).toBe(height);
  expect(link.y).toBeGreaterThanOrEqual(headerBox.y);
  expect(title.y + title.height).toBeLessThanOrEqual(headerBox.y + headerBox.height);
});
