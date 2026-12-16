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
    await page.goto('/dashboard');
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

    const allSettings = page.getByTestId('all-settings-link');
    await page.keyboard.press('Tab');
    await expect(allSettings).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('settings-heading')).toBeFocused();
    await page.goBack();
    await expect(security).toBeFocused();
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
    await page.getByTestId('all-settings-link').click();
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

    await page.goto('/settings/security');
    const settings = page.getByTestId('nav-settings');
    await expect(page.getByTestId('nav-transactions')).toBeVisible();
    await expect(settings).toHaveAttribute('aria-current', 'location');

    await page.getByTestId('all-settings-link').click();
    await expect(settings).toHaveAttribute('aria-current', 'page');
    await page.getByTestId('settings-row-activity').click();
    await expect(page.getByTestId('settings-heading')).toBeFocused();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('download-security-audit').click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^security-audit-.*\.csv$/);
    await expect(settings).toHaveAttribute('aria-current', 'location');

    await page.getByTestId('nav-transactions').click();
    await expect(settings).not.toHaveAttribute('aria-current');
    await settings.click();
    await expect(settings).toHaveAttribute('aria-current', 'page');
    await page.goBack();
    await expect(settings).toBeFocused();
    await page.goBack();
    await expect(settings).toHaveAttribute('aria-current', 'location');
    await page.reload();
    await expect(settings).toHaveAttribute('aria-current', 'location');
  });
});
