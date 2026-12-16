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

  test('phone: More exposes the account routes and keeps its current state @mobile', async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, 'Phone layout only');

    await page.goto('/dashboard');
    const more = page.getByRole('button', { name: 'More', exact: true });
    const sheet = page.getByRole('dialog', { name: 'More' });
    await more.click();
    await expect(sheet.getByRole('link', { name: /^Profile/ })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(more).toBeFocused();

    await more.click();
    await sheet.getByRole('link', { name: 'Sign-in & security', exact: true }).click();
    const security = page.getByRole('heading', { level: 1, name: 'Sign-in & security' });
    await expect(security).toBeFocused();
    await expect(more).toHaveAttribute('aria-current', 'true');
    await expect(sheet).toBeHidden();

    await page.getByRole('link', { name: 'All Settings' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeFocused();
    await page.goBack();
    await expect(security).toBeFocused();
    await page.goForward();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(more).toHaveAttribute('aria-current', 'true');

    await more.click();
    await sheet.getByRole('link', { name: /^Profile/ }).click();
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

  test('Security titles fit at 320px with 200% text @mobile', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 844 });
    for (const path of ['/settings/security', '/settings/activity']) {
      await page.goto(path);
      await page.locator('html').evaluate((root) => {
        root.style.fontSize = '200%';
      });
      const heading = page.getByRole('heading', { level: 1 });
      await expect(heading).toBeVisible();
      expect(await heading.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
      const dock = page.getByRole('navigation', { name: 'Mobile navigation' });
      expect(
        await dock
          .locator('li')
          .evaluateAll((items) => items.every((item) => item.scrollWidth <= item.clientWidth))
      ).toBe(true);
    }
  });
});
