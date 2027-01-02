import { expect, test } from '@playwright/test';
import { base32 } from '@better-auth/utils/base32';
import { createOTP } from '@better-auth/utils/otp';

test.use({ hasTouch: true });

test('app lock gates the installed profile and preserves the login session', async ({
  context,
  page,
  baseURL,
}) => {
  const origin = baseURL!;
  await context.route('**/*', (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort()
  );
  await context.addInitScript(() => {
    // Exercise the installed-app UI without installing an app on the host.
    const match = window.matchMedia.bind(window);
    window.matchMedia = (query) => {
      if (query !== '(display-mode: standalone)') return match(query);
      return Object.defineProperty(match(query), 'matches', { value: true });
    };
  });
  const signIn = async () => {
    const primary = await page.request.post('/api/auth/sign-in/email', {
      headers: { origin },
      data: { email: 'demo@example.com', password: 'demo123456789' },
    });
    const fixtureUri = process.env.APP_LOCK_TEST_TOTP_URI;
    if (!fixtureUri || !primary.ok()) return primary;
    expect((await primary.json()).twoFactorRedirect).toBe(true);
    const encoded = new URL(fixtureUri).searchParams.get('secret') ?? '';
    const secret = new TextDecoder().decode(base32.decode(encoded));
    return page.request.post('/api/auth/two-factor/verify-totp', {
      headers: { origin },
      data: { code: await createOTP(secret).totp() },
    });
  };
  expect((await signIn()).ok()).toBe(true);
  const session = async () =>
    (await context.cookies()).find((cookie) => cookie.name.endsWith('session_token'))?.value;
  const originalSession = await session();
  let expectedSession = originalSession;
  expect(originalSession).toBeDefined();

  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      ctap2Version: 'ctap2_1',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await page.route('**/api/app-lock', (route) => route.fulfill({ status: 503 }));
  await page.goto('/settings/security');
  await expect(page.getByRole('button', { name: 'Lock now' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Could not check App Lock' })).toBeVisible();
  await expect(page).toHaveTitle('Allowealth');
  await expect(page).toHaveURL(origin + '/settings/security');
  await page.unroute('**/api/app-lock');
  await page.getByRole('button', { name: 'Retry' }).click();
  let releaseNavigation!: () => void;
  let navigationStarted!: () => void;
  const canNavigate = new Promise<void>((resolve) => {
    releaseNavigation = resolve;
  });
  const navigationRequested = new Promise<void>((resolve) => {
    navigationStarted = resolve;
  });
  await page.route(
    '**/settings',
    async (route) => {
      navigationStarted();
      await canNavigate;
      await route.continue();
    },
    { times: 1 }
  );
  await page.getByRole('link', { name: 'Back to Settings' }).click();
  await navigationRequested;
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  releaseNavigation();
  await expect(page).toHaveURL(origin + '/settings');
  await expect(page).toHaveTitle('Allowealth');
  await expect(page.locator('body')).toHaveCSS('visibility', 'hidden');
  const settingsTitle = await page.locator('html').getAttribute('data-app-lock-title');
  expect(settingsTitle).toContain('Settings');
  await page.route('**/api/app-lock', (route) => route.fulfill({ status: 503 }));
  await page.evaluate(() => {
    Reflect.deleteProperty(document, 'hidden');
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.getByRole('heading', { name: 'Could not check App Lock' })).toBeVisible();
  await expect(page).toHaveTitle('Allowealth');
  await page.unroute('**/api/app-lock');
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page).toHaveTitle(settingsTitle!);
  await page.getByRole('link', { name: 'Sign-in & security' }).first().click();
  const [register] = await Promise.all([
    page.waitForResponse((response) => response.url().endsWith('/passkey/verify-registration')),
    page.locator('#add-passkey-btn').click(),
  ]);
  expect(register.ok()).toBe(true);
  const passkey = (await register.json()) as { id: string };
  const audit = await page.request.get('/api/security/audit-logs');
  expect(audit.ok()).toBe(true);
  const events = (await audit.text()).split(/\r?\n/).filter((line) => line.includes(passkey.id));
  expect(events).toHaveLength(1);
  expect(events[0]?.split(',').slice(1, 4)).toEqual(['Created Passkey', 'Passkey', passkey.id]);
  await expect
    .poll(
      async () =>
        (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.length
    )
    .toBe(1);

  const locked = async () => {
    await expect(page).toHaveURL((url) => url.pathname === '/app-lock');
    await expect(page.getByRole('heading', { name: 'Allowealth is locked' })).toBeVisible();
    expect((await page.request.get('/api/accounts')).status()).toBe(423);
  };
  const unlock = async (path = '/dashboard') => {
    await page.getByRole('button', { name: 'Unlock', exact: true }).click();
    const target = new URL(path, origin);
    await expect(page).toHaveURL(
      (url) =>
        url.origin === target.origin &&
        url.pathname === target.pathname &&
        !url.searchParams.has('app-lock-ticket') &&
        [...target.searchParams].every(([key, value]) => url.searchParams.get(key) === value)
    );
    await expect(page.getByRole('button', { name: 'Lock now' })).toBeVisible();
    expect(await session()).toBe(expectedSession);
  };

  const siblingBeforeOptIn = await context.newPage();
  await siblingBeforeOptIn.addInitScript(() => {
    window.addEventListener('storage', (event) => event.stopImmediatePropagation(), true);
    BroadcastChannel.prototype.addEventListener = () => {};
  });
  await siblingBeforeOptIn.goto('/dashboard');
  await expect(
    siblingBeforeOptIn.getByRole('heading', { name: 'Dashboard', exact: true }).first()
  ).toBeVisible();
  await page.bringToFront();
  await siblingBeforeOptIn.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.getByRole('button', { name: 'Turn on app lock' }).click();
  await locked();
  await siblingBeforeOptIn.bringToFront();
  await siblingBeforeOptIn.evaluate(() => {
    Reflect.deleteProperty(document, 'hidden');
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(
    siblingBeforeOptIn.getByRole('heading', { name: 'Allowealth is locked' })
  ).toBeVisible();
  await siblingBeforeOptIn.close();
  await page.bringToFront();
  expect(await session()).toBe(originalSession);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() => {
    document.addEventListener('animationstart', (event) => {
      if (event.animationName !== 'launch-logo-glide') return;
      event.animation.pause();
      event.animation.currentTime = 0;
      document.documentElement.dataset.launchPaused = 'true';
    });
  });
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-launch-paused', 'true');
  const launchLogo = await page.locator('[data-app-lock-logo]').boundingBox();
  const viewport = page.viewportSize()!;
  expect(launchLogo!.y + launchLogo!.height / 2).toBeCloseTo(viewport.height / 2, 0);
  expect(launchLogo!.x + launchLogo!.width / 2).toBeCloseTo(viewport.width / 2, 0);
  await expect(page.getByRole('button', { name: 'Unlock', exact: true })).toBeEnabled();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('[data-app-lock-logo]')).toHaveCSS('animation-name', 'none');
  const withheld = await page.request.get('/transactions', {
    headers: { accept: 'text/html' },
    maxRedirects: 0,
  });
  expect(withheld.status()).toBe(303);
  expect(withheld.headers()['referrer-policy']).toBe('no-referrer');
  expect(await withheld.text()).toBe('');
  await page.goto('/transactions');
  await locked();
  await unlock('/transactions');
  expect(await page.evaluate(async () => (await fetch('/api/accounts')).status)).toBe(200);
  await page.setViewportSize({ width: 320, height: 880 });
  for (const [report, title] of [
    ['income', 'Income report'],
    ['expenses', 'Expense report'],
  ] as const) {
    const path = `/reports/${report}?currency=IDR`;
    await page.goto(path);
    await locked();
    await unlock(path);
    const header = page.locator('[data-app-header]');
    const heading = header.getByRole('heading', { name: title, exact: true });
    const currency = header.getByRole('radiogroup', { name: 'Currency selector' });
    const lock = header.getByRole('button', { name: 'Lock now' });
    await expect(heading).toBeVisible();
    await currency.getByRole('radio', { name: /USD/ }).tap();
    await expect(page).toHaveURL((url) => url.searchParams.get('currency') === 'USD');
    await lock.tap();
    await locked();
    await unlock(`/reports/${report}?currency=USD`);
  }

  await page.setViewportSize({ width: 1280, height: 880 });
  await page.goto('/settings/activity');
  await locked();
  await unlock('/settings/activity');
  const [exported] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('download-security-audit').click(),
  ]);
  expect(exported.suggestedFilename()).toMatch(/^security-audit-.*\.csv$/);
  await page.goto('/transactions/export');
  await locked();
  await unlock('/transactions/export');
  const [transactions] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'Download CSV', exact: true }).click(),
  ]);
  expect(transactions.suggestedFilename()).toMatch(/^transactions.*\.csv$/);
  await page.goto('/transactions/import');
  await locked();
  await unlock('/transactions/import');
  const [template] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'Download CSV template', exact: true }).click(),
  ]);
  expect(template.suggestedFilename()).toBe('transactions-template.csv');

  await page.getByRole('link', { name: 'Dashboard', exact: true }).first().click();
  await expect(page).toHaveURL(origin + '/dashboard');
  await expect(page.getByRole('button', { name: 'Lock now' })).toBeVisible();
  await page.getByRole('button', { name: 'Lock now' }).click();
  await locked();

  await cdp.send('WebAuthn.setAutomaticPresenceSimulation', { authenticatorId, enabled: false });
  const unlockButton = page.getByRole('button', { name: 'Unlock', exact: true });
  await expect(unlockButton).toBeEnabled();
  await unlockButton.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Unlock', exact: true })).toBeFocused();
  await locked();
  await cdp.send('WebAuthn.setAutomaticPresenceSimulation', { authenticatorId, enabled: true });

  await page.clock.install();
  const lockButton = page.getByRole('button', { name: 'Lock now' });
  await page.goto('/transactions');
  await locked();
  await unlock('/transactions');
  const more = page.getByRole('button', { name: 'More transaction actions' });
  await page.setViewportSize({ width: 402, height: 880 });
  const currency = page.getByRole('button', { name: /^Currency: / });
  const initialCurrency = await currency.innerText();
  await currency.click();
  await locked();
  await unlock('/transactions');
  await expect(currency).not.toHaveText(initialCurrency);
  await more.click();
  await expect(page.getByRole('menuitem', { name: 'Select transactions' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Shift+Tab');
  await expect(lockButton).toBeFocused();
  await expect(lockButton).toHaveCSS('outline-width', '2px');
  const anchoredPath = '/transactions?type=expense';
  await page.evaluate(
    (path) => history.replaceState(history.state, '', path),
    anchoredPath + '#main-content'
  );
  await lockButton.tap();
  await locked();
  await unlock(anchoredPath);

  const anchorTransactions = () =>
    page.evaluate(() => {
      location.hash = 'main-content';
    });
  const viewGrantHeaders = async () => ({
    'X-Allowealth-App-View': (await page
      .locator('meta[name="app-lock-view"]')
      .getAttribute('content'))!,
  });
  await anchorTransactions();
  const staleView = await viewGrantHeaders();
  const csrf = (await context.cookies()).find((cookie) => cookie.name === 'csrf_token');
  const revoked = await page.request.post('/api/app-lock', {
    headers: { ...staleView, origin, 'X-CSRF-Token': decodeURIComponent(csrf!.value) },
    data: { operation: 'hide' },
  });
  expect(revoked.ok()).toBe(true);
  await page.evaluate(() => {
    void fetch('/api/accounts').catch(() => {});
  });
  await locked();
  await unlock(anchoredPath);

  const lockSibling = await context.newPage();
  await lockSibling.goto('/app-lock');
  await page.bringToFront();
  await anchorTransactions();
  const siblingLockedView = await viewGrantHeaders();
  await lockSibling.evaluate(() => {
    localStorage.setItem('allowealth.app-lock-event', 'lock:' + crypto.randomUUID());
  });
  await locked();
  await expect
    .poll(async () =>
      (await page.request.get('/api/accounts', { headers: siblingLockedView })).status()
    )
    .toBe(423);
  await lockSibling.close();
  await unlock(anchoredPath);

  const setBackground = (hidden: boolean) =>
    page.evaluate((value) => {
      Object.defineProperty(document, 'hidden', { configurable: true, value });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);

  await page.setViewportSize({ width: 1280, height: 880 });
  await page.getByRole('button', { name: 'New Transaction', exact: true }).click();
  const draft = page.locator('#drawer-form-expense-title');
  await expect(draft).toBeVisible();
  const pauseTime = (await page.evaluate(() => Date.now())) + 100;
  await page.clock.pauseAt(pauseTime);
  await draft.pressSequentially('Synthetic draft');
  await expect(draft).toHaveValue('Synthetic draft');
  const lastInput = await page.evaluate(() => Date.now());
  const pingFailed = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/app-lock') &&
      response.request().method() === 'POST' &&
      response.status() === 503
  );
  await page.route('**/api/app-lock', async (route) => {
    if (route.request().postDataJSON()?.operation === 'activity') {
      await route.fulfill({ status: 503 });
    } else {
      await route.fallback();
    }
  });
  await setBackground(true);
  await pingFailed;
  await page.unroute('**/api/app-lock');
  await expect(page.locator('[data-app-lock-now]')).toBeHidden();
  await expect(page).toHaveTitle('Allowealth');
  await expect(draft).toHaveValue('Synthetic draft');
  await expect(page).toHaveURL(origin + anchoredPath);
  await page.clock.setSystemTime(lastInput + 1000);
  await page.route('**/api/app-lock', (route) => route.fulfill({ status: 503 }), { times: 1 });
  const resumeFailed = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/app-lock') &&
      response.request().method() === 'GET' &&
      response.status() === 503
  );
  await setBackground(false);
  await resumeFailed;
  await expect(draft).toBeHidden();
  await expect(draft).toHaveValue('Synthetic draft');
  await page.clock.runFor(2100);
  await expect(draft).toBeVisible();
  await expect(draft).toHaveValue('Synthetic draft');

  await setBackground(true);
  await page.clock.setSystemTime(lastInput + 10 * 60 * 1000 - 1);
  await setBackground(false);
  await expect(draft).toBeVisible();
  const activity = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/app-lock') &&
      response.request().postDataJSON()?.operation === 'activity' &&
      response.ok()
  );
  await draft.press('End');
  await activity;
  const renewedInput = await page.evaluate(() => Date.now());
  await anchorTransactions();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await setBackground(true);
  await page.clock.setSystemTime(lastInput + 10 * 60 * 1000);
  await setBackground(false);
  await expect(draft).toBeVisible();
  await setBackground(true);
  await page.clock.setSystemTime(renewedInput + 10 * 60 * 1000);
  await setBackground(false);
  await locked();
  await unlock(anchoredPath);

  await page.goto('/dashboard');
  await unlock();
  await page.clock.resume();
  await page.clock.fastForward(10 * 60 * 1000 + 100);
  await locked();
  await unlock();
  await page.reload();
  await locked();

  const sibling = await context.newPage();
  await sibling.goto('/dashboard');
  await expect(sibling.getByRole('heading', { name: 'Allowealth is locked' })).toBeVisible();
  await sibling.close();
  await page.bringToFront();
  await locked();
  await page.goBack();
  await locked();

  for (const [width, theme] of [
    [320, 'light'],
    [390, 'light'],
    [390, 'dark'],
    [1280, 'light'],
    [1280, 'dark'],
  ] as const) {
    await page.setViewportSize({ width, height: 880 });
    await page.waitForLoadState('load');
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    await page.clock.runFor(300);
    const action = page.getByRole('button', { name: 'Unlock', exact: true });
    await expect(action).toBeVisible();
    await expect(action).toHaveCSS(
      'color',
      theme === 'dark' ? 'rgb(5, 46, 22)' : 'rgb(255, 255, 255)'
    );
    await expect
      .poll(() => page.locator('body').evaluate((body) => getComputedStyle(body).backgroundColor))
      .toBe(theme === 'dark' ? 'rgb(17, 24, 39)' : 'rgb(255, 255, 255)');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true
    );
    await page.screenshot({
      animations: 'disabled',
      path: test.info().outputPath(`locked-${width}-${theme}.png`),
    });
  }

  await context.setOffline(true);
  await expect(page.getByRole('button', { name: 'Unlock', exact: true })).toBeDisabled();
  await expect(
    page.getByText('You’re offline. Reconnect to unlock.', { exact: true })
  ).toBeVisible();
  await context.setOffline(false);

  expect(
    (await page.request.post('/api/auth/sign-out', { headers: { origin }, data: {} })).ok()
  ).toBe(true);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Session expired' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Go to sign-in' })).toBeVisible();
  expect((await signIn()).ok()).toBe(true);
  expectedSession = await session();
  expect(expectedSession).not.toBe(originalSession);
  await page.goto('/dashboard');
  await locked();
  await cdp.send('WebAuthn.clearCredentials', { authenticatorId });
  await page.getByRole('button', { name: 'Can’t unlock?' }).click();
  await page.getByRole('button', { name: 'Sign in again to recover' }).click();
  await expect(page).toHaveURL(origin + '/login');
  expect((await signIn()).ok()).toBe(true);
  expectedSession = await session();
  await page.goto('/app-lock');
  await locked();
  await page.getByRole('button', { name: 'Can’t unlock?' }).click();
  const [replacement] = await Promise.all([
    page.waitForResponse((response) => response.url().endsWith('/passkey/verify-registration')),
    page.getByRole('button', { name: 'Add replacement passkey' }).click(),
  ]);
  expect(replacement.ok()).toBe(true);
  await expect(page.getByRole('button', { name: 'Unlock', exact: true })).toBeEnabled();
  await locked();
  await unlock();
  await page.getByRole('link', { name: 'Settings', exact: true }).first().click();
  await page.getByRole('link', { name: 'Sign-in & security' }).first().click();
  await page.getByRole('button', { name: 'Turn off app lock' }).click();
  await locked();
  await page.getByRole('button', { name: 'Turn off app lock' }).click();
  await expect(page).toHaveURL(origin + '/settings/security');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Turn on app lock' })).toBeVisible();
  expect(await session()).toBe(expectedSession);

  await page.getByRole('button', { name: 'Turn on app lock' }).click();
  await locked();
  await cdp.send('WebAuthn.clearCredentials', { authenticatorId });
  await page.getByRole('button', { name: 'Can’t unlock?' }).click();
  await page.getByRole('button', { name: 'Sign in again to recover' }).click();
  await expect(page).toHaveURL(origin + '/login');
  expect((await signIn()).ok()).toBe(true);
  await page.goto('/app-lock');
  await locked();
  await page.getByRole('button', { name: 'Can’t unlock?' }).click();
  await page.getByRole('button', { name: 'Turn off app lock after sign-in' }).click();
  await expect(page).toHaveURL(origin + '/settings/security');
  expect((await page.request.get('/api/accounts')).ok()).toBe(true);
  const [readded] = await Promise.all([
    page.waitForResponse((response) => response.url().endsWith('/passkey/verify-registration')),
    page.locator('#add-passkey-btn').click(),
  ]);
  expect(readded.ok()).toBe(true);
  await page.getByRole('button', { name: 'Turn on app lock' }).click();
  await locked();
  const signOutSibling = await context.newPage();
  await signOutSibling.goto('/app-lock');
  await expect(signOutSibling.getByRole('button', { name: 'Unlock', exact: true })).toBeEnabled();
  const staleSibling = await context.newPage();
  await staleSibling.addInitScript(() => {
    window.addEventListener(
      'online',
      (event) => {
        if (event.isTrusted) event.stopImmediatePropagation();
      },
      true
    );
  });
  await staleSibling.goto('/app-lock');
  await expect(staleSibling.getByRole('button', { name: 'Unlock', exact: true })).toBeEnabled();
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('status')).toContainText('Reconnect to finish signing out');
  await page.close();
  await signOutSibling.route('**/api/app-lock', (route) => route.fulfill({ status: 503 }));
  await context.setOffline(false);
  await expect(signOutSibling.getByRole('status')).toContainText('Could not sign out');
  expect(await session()).toBeDefined();
  await signOutSibling.unroute('**/api/app-lock');
  await signOutSibling.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(signOutSibling).toHaveURL(origin + '/login');
  expect(await session()).toBeUndefined();
  expect((await signIn()).ok()).toBe(true);
  const replacementSession = await session();
  expect(replacementSession).toBeDefined();
  await staleSibling.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(session).toBe(replacementSession);
});
