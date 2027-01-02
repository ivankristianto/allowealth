import type { Page } from '@playwright/test';
import {
  bar,
  changeCopy,
  goOffline,
  isDeleted,
  openCopy,
  PASSWORD,
  readCopy,
  saveCopy,
  setHidden,
  signIn,
  startSave,
  status,
  unlock,
} from '../helpers/offline-copy';
import { expect, test } from './test.fixture';

test.use({ storageState: { cookies: [], origins: [] } });

const toast = (page: Page, text: string) =>
  page.locator('#toast-container .alert').filter({ hasText: text });

async function expectReadable(page: Page, selector: string) {
  const covered = await page.locator(selector).evaluate((element) => {
    const box = element.getBoundingClientRect();
    const at = (y: number) => document.elementFromPoint(box.left + 4, y);
    return [box.top + 2, box.bottom - 2].some((y) => !element.contains(at(y)));
  });
  expect(covered).toBe(false);
}

test.describe('every press of Save answers', () => {
  test.use({ viewport: { width: 390, height: 664 }, hasTouch: true });

  test('a refused password is explained under its field, and a save is announced', async ({
    page,
  }) => {
    await signIn(page);
    await page.goto('/settings');
    await page.locator('main a[href="/settings/offline-copy"]').click();
    const password = page.getByLabel('Password', { exact: true });
    const repeat = page.getByLabel('Password again');
    const save = page.getByRole('button', { name: 'Save a copy' });

    await password.fill('sevench');
    await repeat.fill('sevench');
    await save.click();
    const passwordError = '#offline-copy-password-error';
    await expect(page.locator(passwordError)).toHaveText(
      'Use at least 12 characters. You typed 7.'
    );
    await expect(password).toBeFocused();
    await expect(password).toHaveAttribute('aria-invalid', 'true');
    await expect(password).toHaveAccessibleDescription(/You typed 7\./);
    await expectReadable(page, passwordError);

    await password.fill(PASSWORD);
    await expect(page.locator(passwordError)).toBeHidden();
    await save.click();
    const repeatError = '#offline-copy-repeat-error';
    await expect(page.locator(repeatError)).toHaveText('The two passwords are not the same.');
    await expect(repeat).toBeFocused();
    await expectReadable(page, repeatError);

    await page.evaluate(() => {
      const load = window.fetch;
      const released = new Promise((resolve) =>
        document.addEventListener('test:release', resolve, { once: true })
      );
      window.fetch = async (input, init) => {
        if (String(input).startsWith('/transactions')) await released;
        return load(input, init);
      };
    });
    await repeat.fill(PASSWORD);
    await expect(page.locator(repeatError)).toBeHidden();
    await save.click();
    await expect(status(page)).toHaveText('Getting your pages.');
    await expect(page.locator('[data-save-area] button:disabled > span')).toBeVisible();
    await expectReadable(page, '[data-copy-status]');
    await page.evaluate(() => document.dispatchEvent(new Event('test:release')));
    await expect(status(page)).toContainText('Saved.', { timeout: 30_000 });
    await expect(toast(page, 'Saved.')).toBeVisible();
    await expectReadable(page, '[data-copy-status]');

    const before = await readCopy(page);
    await page.evaluate(() => {
      window.fetch = () => Promise.reject(new TypeError('no network'));
    });
    await password.fill(PASSWORD);
    await repeat.fill(PASSWORD);
    await page.getByRole('button', { name: 'Update the copy' }).click();
    const failure = /could not be loaded.*Your previous copy is still here\./;
    await expect(status(page)).toHaveText(failure);
    await expect(toast(page, 'could not be loaded')).toBeVisible();
    expect((await readCopy(page))!.savedAt).toBe(before!.savedAt);

    await page.evaluate(() => {
      IDBFactory.prototype.open = () => {
        throw new Error('storage is unavailable');
      };
    });
    await page.getByRole('button', { name: 'Delete the copy' }).click();
    await expect(page.locator('[data-delete-status]')).toContainText('could not be deleted');
    await expect(toast(page, 'could not be deleted')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Delete the copy' })).toBeEnabled();
  });

  test('a save after an early press clears its message', async ({ page }) => {
    await signIn(page);
    await page.goto('/settings/offline-copy');
    await page.evaluate(() =>
      document.querySelector<HTMLFormElement>('[data-save-offline-copy]')!.submit()
    );
    await expect(page.locator('[data-pressed-early]')).toBeVisible();
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByLabel('Password again').fill(PASSWORD);
    await page.getByRole('button', { name: 'Save a copy' }).click();
    await expect(status(page)).toContainText('Saved.', { timeout: 30_000 });
    await expect(page.locator('[data-pressed-early]')).toHaveCount(0);
  });
});

test.describe('a press before the page script runs', () => {
  test.use({ javaScriptEnabled: false });

  test('says that nothing was saved', async ({ page }) => {
    await signIn(page);
    await page.goto('/settings/offline-copy');
    await page.getByLabel('Password', { exact: true }).fill('sevench');
    await page.getByRole('button', { name: 'Save a copy' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Nothing was saved' })).toBeVisible();
    expect(page.url()).not.toContain('sevench');
  });
});

test('changed dates are refused and an old copy is deleted', async ({ context, page }) => {
  await signIn(page);
  await saveCopy(page);
  const { expiresAt } = (await readCopy(page)) as { expiresAt: number };
  await goOffline(context, page);

  await changeCopy(page, { expiresAt: expiresAt + 86_400_000 });
  await page.reload();
  await unlock(page);
  await expect(page.getByRole('status')).toContainText('didn’t open the copy');

  await changeCopy(page, { expiresAt: Date.now() - 1 });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'The copy was too old' })).toBeVisible();
  await isDeleted(page);
});

test('a copy in the previous format asks for a new one', async ({ context, page }) => {
  await signIn(page);
  await saveCopy(page);
  await changeCopy(page, { format: 2, build: undefined });

  await page.reload();
  await expect(page.locator('[data-saved-copy]')).toContainText('You need a new copy');
  await expect(page.locator('[data-saved-usable]')).toBeHidden();
  await goOffline(context, page);
  await expect(page.getByRole('heading', { name: 'You need a new copy' })).toBeVisible();
  await expect(bar(page)).toHaveCount(0);

  await context.setOffline(false);
  await expect(page.locator('[data-offline-reader]')).toHaveCount(0);
  await saveCopy(page);
  await expect(page.locator('[data-saved-usable]')).toBeVisible();
});

test('the copy goes when it is deleted, on sign-out and for another person', async ({ page }) => {
  await signIn(page);
  await saveCopy(page);
  await page.getByRole('button', { name: 'Delete the copy' }).click();
  await expect(page.locator('[data-delete-status]')).toHaveText('The copy is deleted.');
  await expect(toast(page, 'The copy is deleted.')).toBeVisible();
  await isDeleted(page);

  await saveCopy(page);
  await signIn(page, 'member@example.com');
  await page.goto('/dashboard');
  await isDeleted(page);

  await saveCopy(page);
  await page.context().clearCookies();
  await page.goto('/login');
  await isDeleted(page);

  await signIn(page);
  await saveCopy(page);
  await page.getByTestId('more-sign-out').evaluate((button: HTMLElement) => button.click());
  await expect(page).toHaveURL(/\/login$/);
  await isDeleted(page);
});

for (const [name, takeOver] of [
  [
    'a sign-out',
    async (other: Page) => {
      await other.context().clearCookies();
      await other.goto('/login');
    },
  ],
  [
    'another person',
    async (other: Page) => {
      await signIn(other, 'member@example.com');
      await other.goto('/dashboard');
    },
  ],
] as const) {
  test(`a save that ${name} overtakes stores nothing`, async ({ context, page }) => {
    await signIn(page);
    const other = await context.newPage();
    await page.goto('/settings/offline-copy');
    let overtaken = false;
    await page.exposeFunction('takeOver', async () => {
      overtaken = true;
      await takeOver(other);
    });
    await page.evaluate(() => {
      const load = window.fetch;
      let started = false;
      window.fetch = async (input, init) => {
        if (!started && String(input).startsWith('/budget?')) {
          started = true;
          await (window as unknown as { takeOver: () => Promise<void> }).takeOver();
        }
        return load(input, init);
      };
    });
    await startSave(page);
    await expect(status(page)).toHaveText(
      /Someone else signed in|could not be loaded|was deleted while/
    );
    expect(overtaken).toBe(true);
    await isDeleted(page);
  });
}

test('a save that App Lock covers is reported when the page returns', async ({ page }) => {
  await signIn(page);
  await saveCopy(page);
  const before = await readCopy(page);
  await page.evaluate(() => {
    const load = window.fetch;
    window.fetch = (input, init) =>
      String(input).startsWith('/budget') ? new Promise(() => {}) : load(input, init);
  });
  await startSave(page);
  await expect(status(page)).toHaveText('Getting your pages.');
  await page.evaluate(() => {
    document.documentElement.dataset.appLockShielded = 'true';
    document.dispatchEvent(new Event('app-lock:shield'));
  });

  await page.goto('/settings/offline-copy');
  await expect(status(page)).toHaveText(
    'The last save was interrupted, so nothing was saved. Your previous copy is still here.'
  );
  await expect(toast(page, 'nothing was saved')).toBeVisible();
  expect((await readCopy(page))!.savedAt).toBe(before!.savedAt);
  await page.reload();
  await expect(status(page)).toBeEmpty();
});

test('saving leaves the currency of the live app alone', async ({ context, page }) => {
  await signIn(page);
  await page.goto('/settings/offline-copy');
  const currency = async () =>
    (await context.cookies()).find(({ name }) => name === 'activeCurrency')?.value ?? 'none';
  const before = await currency();
  const seen = new Set<string>();
  page.on('response', async () => {
    seen.add(await currency());
  });
  await startSave(page);
  await expect(status(page)).toContainText('Saved.', { timeout: 30_000 });
  expect([...seen]).toEqual([before]);
});

test('an open copy locks after ten idle minutes even when the clock moves back', async ({
  context,
  page,
}) => {
  await openCopy(context, page);
  await page.evaluate(() => {
    const uptime = performance.now.bind(performance);
    performance.now = () => uptime() + 11 * 60_000;
    Date.now = () => new Date().getTime() - 60_000;
  });
  await page.getByTestId('dashboard-spending-card').click();
  await expect(page.getByRole('button', { name: 'Open the copy' })).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
});

test('the live app opens by itself when the network returns, unless the copy is open', async ({
  context,
  page,
}) => {
  await openCopy(context, page);
  await context.setOffline(false);
  const live = page.getByRole('button', { name: 'Open the live app' });
  await expect(live).toBeVisible({ timeout: 10_000 });
  await expect(bar(page)).toBeVisible();

  await setHidden(page, true);
  await expect(bar(page)).toHaveCount(0);
  await expect(page.getByTestId('dashboard-spending-card')).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/dashboard');
});

test('a covered app offers the copy only while offline', async ({ context, page }) => {
  await signIn(page);
  await saveCopy(page);
  await page.goto('/dashboard');
  await expect(page.locator('html')).not.toHaveAttribute('data-app-lock-pending');
  const link = page.locator('body > [data-offline-copy-link]');
  await page.evaluate(() => document.documentElement.setAttribute('data-app-lock-masked', 'true'));
  await expect(link).toBeHidden();

  await context.setOffline(true);
  await link.click();
  await expect(page.getByRole('button', { name: 'Open the copy' })).toBeVisible();
});
