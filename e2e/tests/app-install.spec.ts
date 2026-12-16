import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Page } from '@playwright/test';
import { test, expect } from './test.fixture';

const manifestPath = '/manifest.webmanifest';
const appleIconPath = '/pwa/apple-touch-icon.png';
const startPath = '/';

async function signIn(page: Page) {
  await page.getByTestId('email-input').fill(process.env.E2E_USER_EMAIL || 'demo@example.com');
  await page.getByTestId('password-input').fill(process.env.E2E_USER_PASSWORD || 'demo123456789');
  await page.getByTestId('login-btn').click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

test('launch uses the normal sign-in and dashboard redirects and install assets are public', async ({
  browser,
  baseURL,
  page,
  request,
}) => {
  const anonymous = await browser.newContext({
    baseURL,
    storageState: { cookies: [], origins: [] },
  });
  try {
    const manifestResponse = await anonymous.request.get(manifestPath, { maxRedirects: 0 });
    expect(manifestResponse.status()).toBe(200);
    expect(manifestResponse.headers()['content-type']).toMatch(/^application\/manifest\+json\b/);
    const manifest = await manifestResponse.json();
    expect(manifest).toMatchObject({
      id: '/',
      name: 'Allowealth',
      short_name: 'Allowealth',
      start_url: startPath,
      scope: '/',
      display: 'standalone',
      theme_color: '#15803d',
      background_color: '#ffffff',
      icons: expect.arrayContaining([
        { src: '/pwa/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/pwa/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        {
          src: '/pwa/icon-maskable-512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable',
        },
      ]),
    });
    const launch = async (client: typeof request) => {
      const response = await client.get(manifest.start_url, { maxRedirects: 0 });
      expect(response.status()).toBe(302);
      return response.headers().location;
    };
    expect(await launch(anonymous.request)).toBe('/login');
    expect(await launch(request)).toBe('/dashboard');

    const loginPage = await anonymous.newPage();
    await loginPage.goto(manifest.start_url);
    await expect(loginPage).toHaveURL(/\/login$/);
    await page.goto(manifest.start_url);
    await expect(page).toHaveURL(/\/dashboard$/);
    for (const layout of [loginPage, page]) {
      await expect(layout.locator('link[rel="manifest"]')).toHaveAttribute('href', manifestPath);
      await expect(layout.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
        'href',
        appleIconPath
      );
    }

    const startupImages = await loginPage
      .locator('link[rel="apple-touch-startup-image"]')
      .evaluateAll((links) => links.map((link) => link.getAttribute('href')!));
    expect(startupImages.length).toBeGreaterThan(0);
    await expect(page.locator('link[rel="apple-touch-startup-image"]')).toHaveCount(
      startupImages.length
    );
    for (const src of [
      ...manifest.icons.map((icon: { src: string }) => icon.src),
      appleIconPath,
      ...startupImages,
    ]) {
      const response = await anonymous.request.get(src, { maxRedirects: 0 });
      expect(response.status()).toBe(200);
      expect(response.headers()['content-type']).toMatch(/^image\/png\b/);
    }
  } finally {
    await anonymous.close();
  }
});

test('Chromium recognizes the app across launch, sign-in, navigation and history', async ({
  baseURL,
}) => {
  // Chromium reports in-incognito for Playwright's default isolated browser context.
  const profile = await mkdtemp(join(tmpdir(), 'pwa-e2e-'));
  try {
    const context = await chromium.launchPersistentContext(profile, {
      baseURL,
      channel: 'chromium',
    });
    try {
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);
      const startURL = new URL(startPath, baseURL).href;
      const expectInstallable = async () => {
        const manifest = await cdp.send('Page.getAppManifest');
        expect(manifest.url).toBe(new URL(manifestPath, startURL).href);
        expect(manifest.errors).toEqual([]);
        expect(manifest.manifest).toMatchObject({
          name: 'Allowealth',
          startUrl: startURL,
          scope: startURL,
          display: expect.stringMatching(/^(?:k)?standalone$/i),
        });
        expect(await cdp.send('Page.getAppId')).toMatchObject({ appId: startURL });
        expect((await cdp.send('Page.getInstallabilityErrors')).installabilityErrors).toEqual([]);
      };

      await test.step('Open the start URL signed out and sign in', async () => {
        await page.goto(startPath);
        await expect(page).toHaveURL(/\/login$/);
        await expectInstallable();
        await signIn(page);
        await expectInstallable();
        await page.goto(startPath);
        await expect(page).toHaveURL(/\/dashboard$/);
        await page.reload();
        await expectInstallable();
      });

      await test.step('Use the transaction drawer and navigate through history', async () => {
        const navigate = async (path: string) => {
          const swapped = page.evaluate(
            () =>
              new Promise<void>((resolve) =>
                document.addEventListener('astro:page-load', () => resolve(), { once: true })
              )
          );
          await page.locator(`a[href="${path}"]:visible`).first().click();
          await swapped;
          await expect(page).toHaveURL(new URL(path, startURL).href);
          await expectInstallable();
        };

        await navigate('/transactions');
        await page.locator('[data-open-transaction-drawer]:visible').first().click();
        await expect(page.locator('#transaction-drawer')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.locator('#transaction-drawer')).toBeHidden();
        await navigate('/settings');
        await expect(page.getByTestId('install-help')).toBeVisible();
        await page.goBack();
        await expect(page).toHaveURL(/\/transactions$/);
        await expectInstallable();
        await page.goForward();
        await expect(page).toHaveURL(/\/settings$/);
        await expectInstallable();
      });

      await test.step('Hide installation help when the browser reports standalone mode', async () => {
        const standalone = await context.newPage();
        await standalone.addInitScript(() => {
          const matchMedia = window.matchMedia.bind(window);
          window.matchMedia = (query) =>
            matchMedia(query === '(display-mode: standalone)' ? 'all' : query);
        });
        await standalone.goto('/settings');
        await expect(standalone).toHaveURL(/\/settings$/);
        await expect(standalone.getByTestId('install-help')).toHaveAttribute('hidden', '');
        await standalone.close();
      });

      await test.step('Relaunch after sign-out and session expiration', async () => {
        await page.locator('[data-profile-button]').click();
        await page.locator('[data-logout-button]:visible').click();
        await expect(page).toHaveURL(/\/login$/);
        await page.goto(startPath);
        await expect(page).toHaveURL(/\/login$/);
        await expectInstallable();

        await signIn(page);
        const response = await page.request.get('/api/auth/get-session');
        expect(response.ok()).toBe(true);
        const { session } = await response.json();
        expect(session.id).toBeTruthy();
        const dbPath = fileURLToPath(new URL('../../db/.e2e.db', import.meta.url));
        execFileSync(
          'bun',
          [
            '--no-env-file',
            '-e',
            `import { Database } from 'bun:sqlite';
             const db = new Database(process.argv[1], { create: false });
             const { changes } = db.run('UPDATE session SET expiresAt = 0 WHERE id = ?', [process.argv[2]]);
             db.close();
             if (changes !== 1) throw new Error('Expected to expire one session');`,
            dbPath,
            session.id,
          ],
          { encoding: 'utf8' }
        );
        await page.goto(startPath);
        await expect(page).toHaveURL(/\/login$/);
        await expectInstallable();
      });
    } finally {
      await context.close();
    }
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
});

test('install help receives the native prompt after client navigation and has keyboard fallback @mobile', async ({
  page,
}, testInfo) => {
  await page.goto('/dashboard');
  await page.evaluate(() => {
    window.dispatchEvent(
      Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
        prompt: async () => {
          document.documentElement.dataset.installPromptCalled = 'true';
          return { outcome: 'dismissed' };
        },
      })
    );
  });

  const nextPage = page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        document.addEventListener('astro:after-swap', () => resolve(), { once: true })
      )
  );
  if (testInfo.project.use.isMobile) await page.locator('[data-more-open]').click();
  await page.locator('a[href="/settings"]:visible').first().click();
  await expect(page).toHaveURL(/\/settings$/);
  await nextPage;
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', manifestPath);
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', appleIconPath);

  const help = page.getByTestId('install-help');
  const install = help.getByTestId('install-native');
  const instructions = help.getByTestId('install-instructions');
  const summary = instructions.locator('summary');
  await expect(install).toBeVisible();
  await install.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('html')).toHaveAttribute('data-install-prompt-called', 'true');
  await expect(install).toBeHidden();
  await expect(summary).toBeFocused();
  await page.keyboard.press('Space');
  await expect(instructions).toHaveJSProperty('open', true);
});
