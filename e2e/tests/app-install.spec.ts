import { test, expect } from './test.fixture';

const manifestPath = '/manifest.webmanifest';
const appleIconPath = '/pwa/apple-touch-icon.png';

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
