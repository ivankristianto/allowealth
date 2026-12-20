import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { registerUserViaAPI, setWorkspaceTimezoneViaAPI } from '../helpers';
import { E2E_BASE_URL } from '../helpers/server-url';
import { expect, test } from './test.fixture';

const VIEWPORTS = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 800 },
] as const;

function watchConsole(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(String(error)));
  return errors;
}

function timezoneCombobox(page: Page) {
  return page.getByRole('combobox', { name: /^timezone$/i });
}

test.describe('Timezone picker', () => {
  for (const viewport of VIEWPORTS) {
    test(`searching "jakarta" and picking it with the keyboard is saved (${viewport.name})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      const errors = watchConsole(page);
      await setWorkspaceTimezoneViaAPI(page.request, 'UTC');
      try {
        await page.goto('/settings/workspace');
        const combobox = timezoneCombobox(page);
        await expect(combobox).toHaveValue('UTC (UTC+00:00)');

        await combobox.click();
        await combobox.pressSequentially('jakarta');
        await expect(combobox).toHaveAttribute('aria-expanded', 'true');
        const listbox = page.getByRole('listbox', { name: 'Timezones' });
        await expect(
          listbox.getByRole('option', { name: 'Asia/Jakarta (UTC+07:00)' })
        ).toBeVisible();
        await expect(listbox.getByRole('option')).toHaveCount(1);
        await expect(page.locator('[data-timezone-status]')).toHaveText('1 result');

        await combobox.press('ArrowDown');
        await combobox.press('Enter');
        await expect(combobox).toHaveAttribute('aria-expanded', 'false');
        await expect(combobox).toHaveValue('Asia/Jakarta (UTC+07:00)');

        const saved = page.waitForResponse(
          (response) =>
            response.url().endsWith('/api/workspace/settings') &&
            response.request().method() === 'PUT'
        );
        await page.getByRole('button', { name: 'Save Changes' }).click();
        expect((await saved).ok()).toBe(true);

        await page.reload();
        await expect(timezoneCombobox(page)).toHaveValue('Asia/Jakarta (UTC+07:00)');
        await expect(page.locator('#workspace-timezone')).toHaveValue('Asia/Jakarta');
        expect(errors).toEqual([]);
      } finally {
        await setWorkspaceTimezoneViaAPI(page.request, 'UTC');
      }
    });
  }

  test('Escape restores the saved zone and free text is never submitted', async ({ page }) => {
    await setWorkspaceTimezoneViaAPI(page.request, 'UTC');
    await page.goto('/settings/workspace');
    const combobox = timezoneCombobox(page);
    await combobox.click();
    await combobox.pressSequentially('atlantis');
    await expect(page.getByText('No timezone matches', { exact: true })).toBeVisible();
    await combobox.press('Escape');
    await expect(combobox).toHaveValue('UTC (UTC+00:00)');
    await expect(page.locator('#workspace-timezone')).toHaveValue('UTC');
  });

  test('onboarding uses the same picker and saves the chosen zone', async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({ baseURL, storageState: undefined });
    const page = await context.newPage();
    const errors = watchConsole(page);
    try {
      await registerUserViaAPI(page.request, {
        email: `tz-picker-${randomUUID()}@example.com`,
        password: 'TestPassword123!',
        name: 'Picker Test User',
      });
      await page.goto('/onboarding');
      const combobox = timezoneCombobox(page);
      await combobox.click();
      await combobox.pressSequentially('new york');
      await combobox.press('Enter');
      await expect(combobox).toHaveValue(/^America\/New York \(UTC-0[45]:00\)$/);

      const saved = page.waitForResponse(
        (response) =>
          response.url().endsWith('/api/workspace/settings') &&
          response.request().method() === 'PUT'
      );
      await page.getByRole('button', { name: 'Continue' }).click();
      expect((await saved).ok()).toBe(true);

      const settings = await page.request.get(`${E2E_BASE_URL}/api/workspace/settings`);
      const body = (await settings.json()) as { data: { settings: { timezone: string } } };
      expect(body.data.settings.timezone).toBe('America/New_York');
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
