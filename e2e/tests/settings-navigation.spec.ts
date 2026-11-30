import { test, expect } from '@playwright/test';

test.describe('Settings navigation', () => {
  test('old profile, security and settings links land on their sections', async ({ page }) => {
    await page.goto('/profile');
    await expect(page).toHaveURL(/\/settings\/profile$/);

    await page.goto('/security?activity_token=missing');
    await expect(page).toHaveURL(/\/settings\/activity\?activity_token=missing$/);

    await page.goto('/security#recent-activity');
    await expect(page).toHaveURL(/\/settings\/activity$/);

    await page.goto('/settings#members');
    await expect(page).toHaveURL(/\/settings\/members$/);
  });

  test('phone: the index opens a section and back returns to it @mobile', async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, 'Phone layout only');

    await page.goto('/dashboard');
    await page.locator('[data-more-open]').click();
    await page.locator('#more-sheet').getByRole('link', { name: 'Settings', exact: true }).click();
    await expect(page).toHaveURL(/\/settings$/);

    await page.locator('[data-settings-row="members"]').click();
    await expect(page).toHaveURL(/\/settings\/members$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Members' })).toBeVisible();

    await page.locator('[data-header-back]').click();
    await expect(page).toHaveURL(/\/settings$/);
  });

  test('desktop: inside a section the sidebar lists the settings sections', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'Desktop sidebar only');

    await page.goto('/settings/security');
    const settingsNav = page.locator('[data-nav-list="settings"]');
    await expect(settingsNav).toBeVisible();
    await expect(page.locator('[data-nav-list="app"]')).toBeHidden();

    await settingsNav.getByRole('link', { name: 'Members' }).click();
    await expect(page).toHaveURL(/\/settings\/members$/);
    await expect(settingsNav.getByRole('link', { name: 'Members' })).toHaveAttribute(
      'aria-current',
      'page'
    );

    await page.locator('[data-settings-back]').click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.locator('[data-nav-list="app"]')).toBeVisible();
    await expect(settingsNav).toBeHidden();
  });
});
