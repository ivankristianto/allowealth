import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { execFileSync } from 'child_process';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { DEFAULT_CATEGORY_COLOR } from '../../src/lib/category-colors';
import { E2E_BASE_URL } from '../helpers/server-url';

const DEFAULT_PASSWORD = 'TestPassword123!';
const E2E_CAPTCHA_TOKEN = process.env.E2E_TURNSTILE_TOKEN;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');
const E2E_DB_PATH = path.join(PROJECT_ROOT, 'db', '.e2e.db');

let testEmailCounter = 0;

function uniqueEmail(prefix: string): string {
  return `${prefix}-${Date.now()}-${testEmailCounter++}@test.com`;
}

function getCaptchaHeaders(): Record<string, string> {
  return E2E_CAPTCHA_TOKEN ? { 'x-captcha-response': E2E_CAPTCHA_TOKEN } : {};
}

function runBunScript(script: string): string {
  return execFileSync('bun', ['-e', script], {
    cwd: PROJECT_ROOT,
    encoding: 'utf-8',
  }).trim();
}

async function registerUser(
  request: APIRequestContext,
  overrides?: { email?: string; password?: string; name?: string }
): Promise<{ email: string; password: string; name: string }> {
  const email = overrides?.email ?? uniqueEmail('e2e-security');
  const password = overrides?.password ?? DEFAULT_PASSWORD;
  const name = overrides?.name ?? 'E2E Security User';

  const response = await request.post(`${E2E_BASE_URL}/api/auth/sign-up/email`, {
    headers: getCaptchaHeaders(),
    data: {
      email,
      password,
      name,
      callbackURL: '/dashboard',
    },
  });

  expect(response.ok()).toBe(true);

  return { email, password, name };
}

async function submitLoginForm(page: Page, email: string, password: string) {
  await page.fill('[data-testid="email-input"]', email);
  await page.fill('[data-testid="password-input"]', password);
  await page.click('[data-testid="login-btn"]');
}

async function loginViaPage(page: Page, email: string, password: string) {
  await page.goto('/login');
  await submitLoginForm(page, email, password);
  await expect
    .poll(() => new URL(page.url()).pathname, { timeout: 15000 })
    .toMatch(/^\/(dashboard|onboarding)$/);
}

function configureAuthState(
  email: string,
  options: {
    credentialAccount: boolean;
    googleLinked: boolean;
    twoFactorEnabled: boolean;
  }
): { userId: string; workspaceId: string } {
  const output = runBunScript(`
    import { Database } from 'bun:sqlite';

    const db = new Database(${JSON.stringify(E2E_DB_PATH)});
    const email = ${JSON.stringify(email.toLowerCase())};
    const state = ${JSON.stringify(options)};
    const now = Date.now();
    const authUser = db.prepare('SELECT id, email FROM user WHERE email = ? LIMIT 1').get(email);
    const domainUser = db.prepare('SELECT id, workspace_id FROM users WHERE email = ? LIMIT 1').get(email);

    if (!authUser?.id || !domainUser?.workspace_id) {
      throw new Error('Test user is missing from the Better Auth or domain tables');
    }

    const existingCredential = db
      .prepare("SELECT password FROM account WHERE userId = ? AND providerId = 'credential' LIMIT 1")
      .get(authUser.id);

    db.prepare('DELETE FROM account WHERE userId = ?').run(authUser.id);

    if (state.credentialAccount) {
      db.prepare(
        "INSERT INTO account (id, accountId, providerId, userId, password, createdAt, updatedAt) VALUES (?, ?, 'credential', ?, ?, ?, ?)"
      ).run(
        'credential-' + authUser.id,
        authUser.email,
        authUser.id,
        existingCredential?.password ?? 'e2e-password-hash',
        now,
        now
      );
    }

    if (state.googleLinked) {
      db.prepare(
        "INSERT INTO account (id, accountId, providerId, userId, accessToken, createdAt, updatedAt) VALUES (?, ?, 'google', ?, 'e2e-google-access-token', ?, ?)"
      ).run('google-' + authUser.id, 'google-account-' + authUser.id, authUser.id, now, now);
    }

    db.prepare('UPDATE user SET twoFactorEnabled = ? WHERE id = ?').run(
      state.twoFactorEnabled ? 1 : 0,
      authUser.id
    );

    if (!state.twoFactorEnabled) {
      db.prepare('DELETE FROM twoFactor WHERE userId = ?').run(authUser.id);
    }

    db.close();
    console.log(JSON.stringify({ userId: authUser.id, workspaceId: domainUser.workspace_id }));
  `);

  return JSON.parse(output);
}

function ensureOnboardingCompleteForUser(email: string): void {
  runBunScript(`
    import { Database } from 'bun:sqlite';

    const db = new Database(${JSON.stringify(E2E_DB_PATH)});
    const email = ${JSON.stringify(email.toLowerCase())};
    const now = Date.now();
    const currentDate = new Date();
    const currentMonth = currentDate.getMonth() + 1;
    const currentYear = currentDate.getFullYear();

    const domainUser = db
      .prepare('SELECT id, workspace_id FROM users WHERE email = ? LIMIT 1')
      .get(email);

    if (!domainUser?.id || !domainUser?.workspace_id) {
      throw new Error('Test domain user not found');
    }

    const workspaceId = domainUser.workspace_id;
    const userId = domainUser.id;

    db.prepare(
      "DELETE FROM workspace_meta WHERE workspace_id = ? AND meta_key IN ('currency', 'monthly_income')"
    ).run(workspaceId);

    db.prepare(
      'INSERT INTO workspace_meta (id, workspace_id, meta_key, meta_value, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run('e2e-currency-' + workspaceId, workspaceId, 'currency', 'IDR', now, now);

    db.prepare(
      'INSERT INTO workspace_meta (id, workspace_id, meta_key, meta_value, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(
      'e2e-monthly-income-' + workspaceId,
      workspaceId,
      'monthly_income',
      '10000000',
      now,
      now
    );

    let category = db
      .prepare(
        "SELECT id FROM budget_categories WHERE workspace_id = ? AND type = 'expense' AND is_active = 1 LIMIT 1"
      )
      .get(workspaceId);

    if (!category?.id) {
      category = { id: 'e2e-expense-category-' + workspaceId };
      db.prepare(
        "INSERT INTO budget_categories (id, workspace_id, created_by_user_id, name, type, income_source_type, icon, color, is_active, created_at, updated_at) VALUES (?, ?, ?, 'E2E Expenses', 'expense', 'other', 'tag', '${DEFAULT_CATEGORY_COLOR}', 1, ?, ?)"
      ).run(category.id, workspaceId, userId, now, now);
    }

    let account = db
      .prepare('SELECT id FROM accounts WHERE workspace_id = ? AND deleted_at IS NULL LIMIT 1')
      .get(workspaceId);

    if (!account?.id) {
      account = { id: 'e2e-cash-account-' + workspaceId };
      db.prepare(
        "INSERT INTO accounts (id, workspace_id, created_by_user_id, name, type, account_class, balance, initial_balance, currency, is_cash_account, status, last_updated, created_at, updated_at) VALUES (?, ?, ?, 'E2E Wallet', 'cash', 'liquid', '500000', '500000', 'IDR', 1, 'active', ?, ?, ?)"
      ).run(account.id, workspaceId, userId, now, now, now);
    }

    const budget = db
      .prepare(
        'SELECT id FROM budgets WHERE workspace_id = ? AND category_id = ? AND month = ? AND year = ? AND currency = ? LIMIT 1'
      )
      .get(workspaceId, category.id, currentMonth, currentYear, 'IDR');

    if (!budget?.id) {
      db.prepare(
        "INSERT INTO budgets (id, workspace_id, created_by_user_id, category_id, month, year, budget_amount, currency, is_closed, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, '2500000', 'IDR', 0, ?, ?)"
      ).run(
        'e2e-budget-' + workspaceId,
        workspaceId,
        userId,
        category.id,
        currentMonth,
        currentYear,
        now,
        now
      );
    }

    const transaction = db
      .prepare('SELECT id FROM transactions WHERE workspace_id = ? AND deleted_at IS NULL LIMIT 1')
      .get(workspaceId);

    if (!transaction?.id) {
      db.prepare(
        "INSERT INTO transactions (id, workspace_id, created_by_user_id, category_id, account_id, type, amount, currency, description, transaction_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'expense', '125000', 'IDR', 'E2E onboarding expense', ?, ?, ?)"
      ).run('e2e-transaction-' + workspaceId, workspaceId, userId, category.id, account.id, now, now, now);
    }

    db.close();
  `);
}

function generateCurrentMfaCode(email: string): string {
  return runBunScript(`
    import { Database } from 'bun:sqlite';
    import { symmetricDecrypt } from 'better-auth/crypto';
    import { createOTP } from '@better-auth/utils/otp';

    const db = new Database(${JSON.stringify(E2E_DB_PATH)});
    const email = ${JSON.stringify(email.toLowerCase())};
    const secretKey =
      process.env.BETTER_AUTH_SECRET ??
      (process.env.NODE_ENV === 'production'
        ? (() => {
            throw new Error('BETTER_AUTH_SECRET must be set in production');
          })()
        : 'better-auth-dev-secret-for-local-development-only-0123456789');

    const row = db
      .prepare(
        'SELECT twoFactor.secret AS encryptedSecret FROM twoFactor INNER JOIN user ON user.id = twoFactor.userId WHERE lower(user.email) = ? LIMIT 1'
      )
      .get(email);

    if (!row?.encryptedSecret) {
      throw new Error('Encrypted two-factor secret not found for test user');
    }

    const secret = await symmetricDecrypt({
      key: secretKey,
      data: row.encryptedSecret,
    });

    const code = await createOTP(secret, { digits: 6, period: 30 }).totp();
    db.close();
    console.log(code);
  `);
}

async function resetMfaBannerDismissal(page: Page): Promise<void> {
  await page.evaluate(() => localStorage.removeItem('mfa-banner-dismissed'));
}

test.describe('security auth', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('renames and removes passkeys and refreshes the passkey list', async ({ page, request }) => {
    const { email, password } = await registerUser(request);
    ensureOnboardingCompleteForUser(email);
    runBunScript(`
      import { Database } from 'bun:sqlite';

      const db = new Database(${JSON.stringify(E2E_DB_PATH)});
      const user = db.query('SELECT id FROM user WHERE email = ?').get(${JSON.stringify(email)});
      const insert = db.query(
        'INSERT INTO passkey (id, name, publicKey, userId, credentialID, counter, deviceType, backedUp, createdAt, updatedAt) ' +
        "VALUES (?, ?, 'inert-e2e-fixture', ?, ?, 0, 'singleDevice', 0, unixepoch(), unixepoch())"
      );
      for (const name of [null, 'Second fixture', 'Third fixture', 'Fourth fixture']) {
        const id = crypto.randomUUID();
        insert.run(id, name, user.id, id);
      }
      db.close();
    `);
    await loginViaPage(page, email, password);
    await page.goto('/settings/security');

    const fragment = (url: URL) =>
      url.pathname === '/settings/security' && url.searchParams.get('_render') === 'html';
    const remove = page.getByTestId('passkeys-list').getByTestId('remove-passkey');
    const confirm = page.getByTestId('confirm-remove-passkey');
    const errorToast = page.getByTestId('toast-error');
    await expect(remove).toHaveCount(4);

    const newName = '<b>Work</b> phone';
    const renameUnnamed = page.getByRole('button', { name: 'Rename Passkey', exact: true });
    await renameUnnamed.click();
    const nameInput = page.getByRole('textbox', { name: 'Name', exact: true });
    await expect(nameInput).toHaveValue('Passkey');
    await nameInput.fill('Unsaved');
    await nameInput.press('Escape');
    await expect(renameUnnamed).toBeFocused();
    await renameUnnamed.click();
    await nameInput.fill(newName);
    await nameInput.press('Enter');
    await expect(
      page.getByRole('button', { name: `Rename ${newName}`, exact: true })
    ).toBeFocused();
    await page.getByRole('button', { name: `Remove ${newName}`, exact: true }).click();
    const removeDialog = page.locator('#delete-passkey-modal');
    await expect(removeDialog).toContainText(newName);
    await removeDialog.getByRole('button', { name: 'Cancel' }).click();
    await page.reload();
    await expect(page.getByTestId('passkeys-list')).toContainText(newName);

    function renamePasskeyTable(source: string, target: string) {
      runBunScript(`
        import { Database } from 'bun:sqlite';
        const db = new Database(${JSON.stringify(E2E_DB_PATH)});
        db.exec(${JSON.stringify(`ALTER TABLE ${source} RENAME TO ${target}`)});
        db.close();
      `);
    }
    await page.route(
      fragment,
      async (route) => {
        renamePasskeyTable('passkey', 'unavailable_passkey');
        const response = await route.fetch().finally(() => {
          renamePasskeyTable('unavailable_passkey', 'passkey');
        });
        await route.fulfill({ response });
      },
      { times: 1 }
    );
    await remove.first().click();
    const failed = page.waitForResponse((response) => fragment(new URL(response.url())));
    await confirm.click();
    const failure = await failed;
    expect(failure.status()).toBe(500);
    expect(failure.headers()['cache-control']).toBe('private, no-store');
    await expect(errorToast).toBeVisible();
    await expect(remove).toHaveCount(4);
    await errorToast.getByRole('button', { name: 'Dismiss notification' }).click();
    await expect(errorToast).toHaveCount(0);

    await page.route(
      fragment,
      (route) => route.fulfill({ status: 302, headers: { Location: '/login' } }),
      { times: 1 }
    );
    await remove.nth(1).click();
    await confirm.click();
    await expect(errorToast).toBeVisible();
    await expect(remove).toHaveCount(4);

    await remove.nth(2).click();
    const refreshed = page.waitForResponse((response) => fragment(new URL(response.url())));
    await confirm.click();
    const response = await refreshed;
    expect(response.ok()).toBe(true);
    expect(response.headers()['cache-control']).toBe('private, no-store');
    await expect(remove).toHaveCount(1);

    await remove.first().click();
    await confirm.click();
    await expect(page.getByTestId('passkeys-empty')).toBeVisible();
  });

  test('Google sign-in returns to the page the user was sent to sign in from', async ({ page }) => {
    const callbackURLs: string[] = [];
    // Stand in for Google: record what the button asked for and send the browser back to /login.
    await page.route('**/api/auth/sign-in/social', async (route) => {
      callbackURLs.push(route.request().postDataJSON().callbackURL);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ url: '/login?google-started=true', redirect: true }),
      });
    });

    const cases = [
      { redirect: '/transactions?month=2026-05', expected: '/transactions?month=2026-05' },
      { redirect: '//evil.example/steal', expected: '/dashboard' },
      { redirect: '/.//evil.example', expected: '/dashboard' },
    ];
    for (const { redirect, expected } of cases) {
      await page.goto(`/login?redirect=${encodeURIComponent(redirect)}`);
      await page.getByRole('button', { name: 'Sign in with Google' }).click();
      await expect(page).toHaveURL(/google-started=true/);
      expect(callbackURLs.at(-1)).toBe(expected);
    }
    expect(callbackURLs).toHaveLength(cases.length);
  });

  test('a failed Google sign-in says why and never repeats text from the address', async ({
    page,
  }) => {
    const message = page.getByTestId('login-error').getByRole('alert');
    await page.goto('/login?error=access_denied&error_description=from-the-address');
    await expect(message).toContainText('Google was cancelled');
    await expect(page.locator('body')).not.toContainText('from-the-address');
    expect(
      await page.evaluate(() => document.activeElement?.querySelector('[role="alert"]') !== null)
    ).toBe(true);

    await page.goto(`/login?error=${encodeURIComponent('<img src=x onerror=alert(1)>')}`);
    await expect(message).toContainText('You are not signed in');
    await expect(page.locator('body')).not.toContainText('onerror');

    await page.goto('/login');
    await expect(message).toHaveCount(0);
  });

  test('the Google button shows it is working and comes back after a failure', async ({ page }) => {
    let answer = () => {};
    let status = 500;
    const errorPaths: string[] = [];
    await page.route('**/api/auth/sign-in/social', async (route) => {
      errorPaths.push(route.request().postDataJSON().errorCallbackURL);
      await new Promise<void>((resolve) => (answer = resolve));
      if (status) await route.fulfill({ status, contentType: 'application/json', body: '{}' });
      else await route.abort();
    });
    await page.goto('/login?redirect=%2Faccounts%3Fview%3Dall');
    const button = page.locator('[data-google-auth-button]');

    for (const [nextStatus, text] of [
      [500, 'Google did not open'],
      [429, 'Too many tries'],
      [0, 'Google did not open'],
    ] as const) {
      status = nextStatus;
      const sent = errorPaths.length + 1;
      await button.click();
      await expect(button).toContainText('Opening Google...');
      await expect(button).toHaveAttribute('aria-busy', 'true');
      await expect.poll(() => errorPaths.length).toBe(sent);
      answer();
      await expect(page.getByRole('alert').filter({ hasText: text })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
      await expect(button).toHaveAttribute('aria-busy', 'false');
    }
    expect(errorPaths).toEqual(Array(3).fill('/login?redirect=%2Faccounts%3Fview%3Dall'));
  });

  test('authenticated user can start Google linking and only sees unlink when it is safe', async ({
    page,
    request,
  }) => {
    const { email, password } = await registerUser(request);
    await loginViaPage(page, email, password);

    configureAuthState(email, {
      credentialAccount: true,
      googleLinked: false,
      twoFactorEnabled: false,
    });

    const linkRequests: string[] = [];
    await page.route('**/api/auth/link-social', async (route) => {
      linkRequests.push(route.request().url());
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          url: '/settings/security?google-link-started=true',
          redirect: true,
        }),
      });
    });

    await page.goto('/settings/security?error=email_does_not_match');
    await expect(page.locator('#connect-google-error')).toBeInViewport();
    await expect(page.locator('#connect-google-error')).toContainText('different email address');

    await page.goto('/settings/security');
    await expect(page.locator('#connect-google-error')).toHaveCount(0);
    await page.getByTestId('connect-google-btn').click();

    await expect.poll(() => linkRequests.length).toBe(1);
    await expect(page).toHaveURL(/google-link-started=true/);

    configureAuthState(email, {
      credentialAccount: true,
      googleLinked: true,
      twoFactorEnabled: false,
    });

    await page.goto('/settings/security');
    await expect(page.getByTestId('disconnect-google-btn')).toBeVisible();

    configureAuthState(email, {
      credentialAccount: false,
      googleLinked: true,
      twoFactorEnabled: false,
    });

    await page.goto('/settings/security');
    await expect(page.getByTestId('disconnect-google-btn')).toHaveCount(0);
  });

  test('reopening MFA setup ignores a previous opening’s delayed responses', async ({
    page,
    request,
  }) => {
    const { email, password } = await registerUser(request);
    await loginViaPage(page, email, password);
    ensureOnboardingCompleteForUser(email);
    await page.goto('/settings/security');

    const oldSetup = Promise.withResolvers<void>();
    const setupStarted = Promise.withResolvers<void>();
    const oldVerify = Promise.withResolvers<void>();
    const verifyStarted = Promise.withResolvers<void>();
    let setupCalls = 0;
    await page.route('**/api/auth/two-factor/enable', async (route) => {
      setupCalls += 1;
      if (setupCalls === 1) {
        setupStarted.resolve();
        await oldSetup.promise;
        await route.fulfill({
          status: 400,
          json: { code: 'FIXTURE_ERROR', message: 'Error from the previous opening' },
        });
        return;
      }
      await route.fulfill({
        json: {
          method: 'totp',
          totpURI: 'otpauth://totp/Fixture?secret=JBSWY3DPEHPK3PXP',
          backupCodes: [],
        },
      });
    });
    await page.route('**/api/auth/two-factor/verify-totp', async (route) => {
      verifyStarted.resolve();
      await oldVerify.promise;
      await route.fulfill({ json: { status: true } });
    });

    await page.route('**/api/security/activity', (route) => route.fulfill({ status: 204 }));
    await page.evaluate(() => {
      const fetch = window.fetch;
      window.fetch = async (input, init) => {
        const response = await fetch(input, init);
        if (input === '/api/security/activity') {
          // Let the submit handler run its final continuation before the test checks the dialog.
          window.fetch = fetch;
          window.setTimeout(() => {
            document.documentElement.dataset.mfaVerificationSettled = 'true';
          }, 0);
        }
        return response;
      };
    });

    const enable = page.getByTestId('enable-mfa-btn');
    const dialog = page.getByRole('dialog', { name: 'Authenticator setup' });
    const passwordInput = dialog.getByTestId('mfa-password-input');
    const notice = dialog.getByRole('alert');

    const releaseResponse = async (
      path: string,
      release: ReturnType<typeof Promise.withResolvers<void>>
    ) => {
      const response = page.waitForResponse((response) => response.url().endsWith(path));
      release.resolve();
      await (await response).finished();
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
          })
      );
    };

    try {
      await enable.click();
      await passwordInput.fill(password);
      await dialog.getByTestId('mfa-start-btn').click();
      await setupStarted.promise;
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await enable.click();
      await expect(passwordInput).toBeFocused();

      await releaseResponse('/two-factor/enable', oldSetup);
      await expect(notice).toHaveText('');
      await expect(passwordInput).toBeFocused();
      await passwordInput.fill(password);
      await dialog.getByTestId('mfa-start-btn').click();
      await dialog.getByTestId('mfa-continue-btn').click();
      await dialog.getByTestId('mfa-verification-input').fill('123456');
      await dialog.getByTestId('mfa-verify-btn').click();
      await verifyStarted.promise;

      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await enable.click();
      await expect(passwordInput).toBeFocused();
      oldVerify.resolve();
      await expect(page.locator('html')).toHaveAttribute('data-mfa-verification-settled', 'true');

      await expect(dialog).toBeVisible();
      await expect(passwordInput).toBeFocused();
      await dialog.getByTestId('mfa-start-btn').click();
      await expect(notice).toContainText('Please enter your account password.');
      await expect(passwordInput).toHaveAccessibleDescription(
        'Please enter your account password.'
      );
      await expect(passwordInput).toBeFocused();
    } finally {
      oldSetup.resolve();
      oldVerify.resolve();
    }
  });

  test('user can enable TOTP, recover with a backup code, and disable 2FA', async ({
    page,
    request,
    browser,
  }) => {
    const { email, password } = await registerUser(request);
    await loginViaPage(page, email, password);

    ensureOnboardingCompleteForUser(email);

    await page.goto('/dashboard');
    await resetMfaBannerDismissal(page);
    await page.reload();
    await expect(page.locator('[data-mfa-enable-banner]')).toBeVisible();

    await page.goto('/settings/security');
    await page.getByTestId('enable-mfa-btn').click();
    await page.getByTestId('mfa-password-input').fill(password);
    await page.getByTestId('mfa-start-btn').click();

    const manualCode = page.locator('[data-manual-code]');
    await expect(manualCode).toBeVisible();

    const secret = (await manualCode.textContent())?.trim();
    expect(secret).toBeTruthy();

    await page.getByRole('button', { name: 'I have scanned this code' }).click();
    await expect(page.getByTestId('mfa-verification-input')).toBeVisible();
    await page.getByTestId('mfa-verification-input').fill(generateCurrentMfaCode(email));
    await page.getByTestId('mfa-verify-btn').click();

    const backupCodeItems = page.getByTestId('mfa-backup-code');
    await expect.poll(async () => await backupCodeItems.count()).toBeGreaterThan(0);
    const backupCode = (await backupCodeItems.first().textContent())?.trim() ?? '';
    await page.locator('[data-backup-codes-saved]').check();
    await page.locator('[data-close-backup-codes]').click();

    await expect(page.getByTestId('disable-mfa-btn')).toBeVisible();

    const recoveryContext = await browser.newContext({ baseURL: new URL(page.url()).origin });
    try {
      const recoveryPage = await recoveryContext.newPage();
      await recoveryPage.goto('/login');
      await submitLoginForm(recoveryPage, email, password);
      await expect(recoveryPage).toHaveURL(/\/login\/verify-mfa/);
      await recoveryPage.getByTestId('toggle-backup-btn').press('Enter');
      const backupInput = recoveryPage.getByTestId('backup-code-input');
      await expect(backupInput).toBeFocused();
      await backupInput.fill(backupCode);
      await recoveryPage.getByTestId('mfa-verify-btn').click();
      await expect(recoveryPage).toHaveURL(/\/dashboard/);
    } finally {
      await recoveryContext.close();
    }

    await page.goto('/settings/members');
    const currentUserId = await page.locator('[data-settings-page]').getAttribute('data-user-id');
    expect(currentUserId).toBeTruthy();
    await expect(
      page.locator(
        `[data-member-item][data-member-id="${currentUserId}"] [aria-label="Two-step verification on"]`
      )
    ).toBeVisible();

    await page.goto('/dashboard');
    await resetMfaBannerDismissal(page);
    await page.reload();
    await expect(page.locator('[data-mfa-enable-banner]')).toHaveCount(0);

    await page.goto('/settings/security');
    const actions: string[] = [];
    page.on('request', (request) => {
      if (/two-factor\/(disable|generate-backup-codes)$/.test(request.url())) {
        actions.push(request.url().split('/').at(-1)!);
      }
    });
    await page.getByTestId('disable-mfa-btn').click();
    await page.keyboard.press('Escape');
    await page.getByTestId('regenerate-backup-btn').click();
    await page.getByTestId('mfa-password-confirm-input').fill(password);
    await page.getByTestId('mfa-confirm-submit').click();
    await expect(backupCodeItems.first()).toBeVisible();
    expect(actions).toEqual(['generate-backup-codes']);
    await page.locator('[data-backup-codes-saved]').check();
    await Promise.all([
      page.waitForEvent('load'),
      page.locator('[data-close-backup-codes]').click(),
    ]);

    await page.getByTestId('disable-mfa-btn').click();
    await page.getByTestId('mfa-password-confirm-input').fill(password);
    await page.getByTestId('mfa-confirm-submit').click();

    await expect(page.getByTestId('enable-mfa-btn')).toBeVisible();

    await page.goto('/settings/members');
    await expect(
      page.locator(
        `[data-member-item][data-member-id="${currentUserId}"] [aria-label="Two-step verification on"]`
      )
    ).toHaveCount(0);

    await page.goto('/dashboard');
    await resetMfaBannerDismissal(page);
    await page.reload();
    await expect(page.locator('[data-mfa-enable-banner]')).toBeVisible();
  });
});

/** The real promotion path: the CLI sets the role and removes the workspace. */
function promoteToSuperAdmin(email: string): void {
  execFileSync('bun', ['run', 'aw', 'admin', 'create-super-admin', '--email', email], {
    cwd: PROJECT_ROOT,
    env: { ...process.env, DATABASE_URL: 'db/.e2e.db' },
    stdio: 'pipe',
  });
}

async function loginAsSuperAdmin(page: Page, email: string, password: string) {
  await page.goto('/login');
  await submitLoginForm(page, email, password);
  await expect.poll(() => new URL(page.url()).pathname, { timeout: 15000 }).toBe('/admin');
}

test.describe('super admin account settings', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('super admin changes their password and turns two-step on and off from settings', async ({
    page,
    request,
  }) => {
    const { email, password } = await registerUser(request, { name: 'E2E Super Admin' });
    promoteToSuperAdmin(email);
    await loginAsSuperAdmin(page, email, password);

    await page.goto('/settings');
    await expect(page.getByTestId(/^settings-row-/)).toHaveCount(2);
    await expect(page.locator('[data-settings-row="profile"]')).toBeVisible();
    await expect(page.locator('[data-settings-row="security"]')).toBeVisible();

    for (const section of ['apps', 'activity', 'workspace', 'members', 'data']) {
      await page.goto(`/settings/${section}`);
      await expect(page).toHaveURL(/\/admin$/);
    }

    await page.goto('/settings/profile');
    await expect(page.locator('#email')).toHaveValue(email.toLowerCase());
    await page.locator('#full-name').fill('E2E Root Admin');
    await page.locator('#phone').fill('+628123456789');
    const profileSaved = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/user/profile') && response.request().method() === 'PUT'
    );
    await page.locator('#profile-form button[type="submit"]').click();
    expect((await profileSaved).ok()).toBe(true);

    const themeSaved = page.waitForResponse((response) =>
      response.url().endsWith('/api/user/theme')
    );
    await page.locator('#appearances-form input[value="dark"]').check({ force: true });
    expect((await themeSaved).ok()).toBe(true);

    await page.reload();
    await expect(page.locator('#full-name')).toHaveValue('E2E Root Admin');
    await expect(page.locator('#phone')).toHaveValue('+628123456789');
    await expect(page.locator('html')).toHaveAttribute('data-theme-preference', 'dark');

    const adminResponse = await page.goto('/admin');
    expect(adminResponse?.ok()).toBe(true);

    await page.goto('/settings/security');
    await expect(page.getByTestId('admin-nav-settings')).toHaveAttribute(
      'aria-current',
      'location'
    );
    await expect(page.getByTestId('admin-nav-admin')).toBeVisible();
    await page.getByTestId('header-back-link').click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByTestId(/^settings-row-/)).toHaveCount(2);
    await page.goto('/settings/security');
    const newPassword = 'NewPassword456!';
    await page.locator('[data-password-change] summary').click();
    await page.locator('#old-password').fill(password);
    await page.locator('#new-password').fill(newPassword);
    await page.locator('#confirm-password').fill(newPassword);
    const passwordChanged = page.waitForResponse((response) =>
      response.url().endsWith('/api/user/password')
    );
    await page.locator('#password-change-form button[type="submit"]').click();
    expect((await passwordChanged).ok()).toBe(true);

    await page.context().clearCookies();
    await loginAsSuperAdmin(page, email, newPassword);

    await page.goto('/settings/security');
    await page.getByTestId('enable-mfa-btn').click();
    await page.getByTestId('mfa-password-input').fill(newPassword);
    await page.getByTestId('mfa-start-btn').click();
    await expect(page.locator('[data-manual-code]')).toBeVisible();
    await page.getByRole('button', { name: 'I have scanned this code' }).click();
    await page.getByTestId('mfa-verification-input').fill(generateCurrentMfaCode(email));
    await page.getByTestId('mfa-verify-btn').click();

    const backupCodeItems = page.getByTestId('mfa-backup-code');
    await expect.poll(async () => await backupCodeItems.count()).toBeGreaterThan(0);
    await page.locator('[data-backup-codes-saved]').check();
    await page.locator('[data-close-backup-codes]').click();
    await expect(page.getByTestId('disable-mfa-btn')).toBeVisible();

    await page.goto('/settings');
    await expect(page.locator('[data-two-step-off]')).toHaveCount(0);

    await page.goto('/settings/security');
    await page.getByTestId('disable-mfa-btn').click();
    await page.getByTestId('mfa-password-confirm-input').fill(newPassword);
    await page.getByTestId('mfa-confirm-submit').click();
    await expect(page.getByTestId('enable-mfa-btn')).toBeVisible();
  });
});
