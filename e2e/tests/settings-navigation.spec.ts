import { test, expect } from '@playwright/test';

test.describe('Settings navigation', () => {
  test('old profile, security and settings links land on their sections', async ({ page }) => {
    await page.goto('/profile');
    await expect(page).toHaveURL(/\/settings\/profile$/);

    await page.goto('/security?activity_token=missing');
    await expect(page).toHaveURL(/\/settings\/activity\?activity_token=missing$/);
    const activity = page.getByRole('heading', { level: 1, name: 'Security activity' });
    await page.getByRole('link', { name: 'Show all activity' }).click();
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

  test('phone: More exposes the account routes and keeps its current state @mobile', async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, 'Phone layout only');

    await page.setViewportSize({ width: 320, height: 844 });
    await page.addInitScript(() => {
      document.addEventListener('astro:page-load', () => {
        document.documentElement.style.fontSize = '200%';
      });
    });
    await page.goto('/dashboard');
    const more = page.getByRole('button', { name: 'More', exact: true });
    const sheet = page.getByRole('dialog', { name: 'More' });
    await more.click();
    const profile = sheet.getByRole('link', { name: /^Profile/ });
    const profileName = (await profile.locator('p').innerText()).trim();
    await expect(profile).toHaveAccessibleName(`Profile ${profileName}`);
    await expect(profile).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(more).toBeFocused();

    await more.click();
    await sheet.getByRole('link', { name: 'Sign-in & security', exact: true }).click();
    const security = page.getByRole('heading', { level: 1, name: 'Sign-in & security' });
    await expect(security).toBeFocused();
    await expect(more).toHaveAttribute('aria-current', 'true');
    await expect(sheet).toBeHidden();
    expect(await security.evaluate((title) => title.scrollWidth <= title.clientWidth)).toBe(true);

    const allSettings = page.getByRole('link', { name: 'All Settings' });
    await page.keyboard.press('Tab');
    await expect(allSettings).toBeFocused();
    await page.keyboard.press('Enter');
    const settings = page.getByRole('heading', { level: 1, name: 'Settings' });
    await expect(settings).toBeFocused();
    const planned = page.locator('[data-planned-setting]');
    expect(await planned.evaluate((row) => row.scrollWidth <= row.clientWidth)).toBe(true);
    await page.goBack();
    await expect(security).toBeFocused();
    await page.goForward();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(settings).toBeFocused();
    await expect(more).toHaveAttribute('aria-current', 'true');

    await more.click();
    await profile.click();
    await expect(page).toHaveURL(/\/settings\/profile$/);
    await page.reload();
    await expect(more).toHaveAttribute('aria-current', 'true');
  });

  test('desktop: Settings remains selected in the app rail across section navigation', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'Desktop sidebar only');

    await page.goto('/settings/security');
    const rail = page.getByRole('navigation', { name: 'Main navigation' });
    const settings = rail.getByRole('link', { name: 'Settings', exact: true });
    await expect(rail.getByRole('link', { name: 'Transactions', exact: true })).toBeVisible();
    await expect(settings).toHaveAttribute('aria-current', 'page');
    await expect(settings).toBeInViewport({ ratio: 1 });

    await page.getByRole('link', { name: 'All Settings' }).click();
    await page.locator('[data-settings-row="members"]').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Members' })).toBeFocused();
    await expect(settings).toHaveAttribute('aria-current', 'page');
    await expect(rail.getByRole('link', { name: 'Members' })).toHaveCount(0);

    await rail.getByRole('link', { name: 'Transactions', exact: true }).click();
    await expect(settings).not.toHaveAttribute('aria-current', 'page');
    await page.goBack();
    await expect(settings).toHaveAttribute('aria-current', 'page');
    await page.reload();
    await expect(settings).toHaveAttribute('aria-current', 'page');
  });
});
