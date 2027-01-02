import { test, expect, type APIRequestContext } from '@playwright/test';
import { execFileSync } from 'child_process';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { E2E_BASE_URL } from '../helpers/server-url';

const E2E_CAPTCHA_TOKEN = process.env.E2E_TURNSTILE_TOKEN;
const E2E_USER_EMAIL = process.env.E2E_USER_EMAIL || 'demo@example.com';
const E2E_USER_PASSWORD = process.env.E2E_USER_PASSWORD || 'demo123456789';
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

async function registerUser(
  request: APIRequestContext,
  overrides?: { email?: string; password?: string; name?: string }
): Promise<{ email: string; password: string; name: string }> {
  const email = overrides?.email ?? uniqueEmail('e2e-auth');
  const password = overrides?.password ?? 'TestPassword123!';
  const name = overrides?.name ?? 'E2E Auth User';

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

async function loginViaPage(
  page: import('@playwright/test').Page,
  email: string,
  password: string
) {
  await page.goto('/login');
  await submitLoginForm(page, email, password);
}

async function submitLoginForm(
  page: import('@playwright/test').Page,
  email: string,
  password: string
) {
  await page.fill('[data-testid="email-input"]', email);
  await page.fill('[data-testid="password-input"]', password);
  await page.click('[data-testid="login-btn"]');
}

async function browserPost<T>(
  page: import('@playwright/test').Page,
  path: string,
  body?: Record<string, unknown>,
  headers?: Record<string, string>
): Promise<{ ok: boolean; status: number; json: T | null }> {
  return page.evaluate(
    async ({ requestPath, requestBody, requestHeaders }) => {
      const response = await fetch(requestPath, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...requestHeaders,
        },
        body: requestBody ? JSON.stringify(requestBody) : undefined,
      });

      const text = await response.text();

      return {
        ok: response.ok,
        status: response.status,
        json: text ? JSON.parse(text) : null,
      };
    },
    { requestPath: path, requestBody: body ?? null, requestHeaders: headers ?? {} }
  );
}

function getPasswordResetToken(email: string): string | null {
  const sqliteScript = `
    import { Database } from 'bun:sqlite';
    const db = new Database(${JSON.stringify(E2E_DB_PATH)}, { readonly: true });
    const row = db.prepare(
      \`SELECT REPLACE(v.identifier, 'reset-password:', '') AS token
       FROM verification v
       JOIN user u ON v.value = u.id
       WHERE u.email = ?
         AND v.identifier LIKE 'reset-password:%'
       ORDER BY v.createdAt DESC
       LIMIT 1\`
    ).get(${JSON.stringify(email.toLowerCase())});
    db.close();
    console.log(JSON.stringify({ token: row?.token ?? null }));
  `;

  const output = execFileSync('bun', ['-e', sqliteScript], {
    cwd: PROJECT_ROOT,
    encoding: 'utf-8',
  }).trim();

  return JSON.parse(output).token ?? null;
}

function markUserTwoFactorEnabled(email: string): void {
  const sqliteScript = `
    import { Database } from 'bun:sqlite';
    const db = new Database(${JSON.stringify(E2E_DB_PATH)});
    const user = db
      .prepare('SELECT id FROM user WHERE email = ? LIMIT 1')
      .get(${JSON.stringify(email.toLowerCase())}) as { id?: string } | undefined;

    if (!user?.id) {
      throw new Error('User not found for 2FA setup');
    }

    db.prepare('UPDATE user SET twoFactorEnabled = 1 WHERE id = ?').run(user.id);
    db.close();
  `;

  execFileSync('bun', ['-e', sqliteScript], {
    cwd: PROJECT_ROOT,
    encoding: 'utf-8',
  });
}

test.describe('auth core', () => {
  test.describe('signed out flows', () => {
    test.use({ storageState: { cookies: [], origins: [] } });

    test('email/password login success @mobile', async ({ page, request }) => {
      const { email, password } = await registerUser(request);

      await loginViaPage(page, email, password);

      await expect
        .poll(() => new URL(page.url()).pathname, { timeout: 15000 })
        .toMatch(/^\/(dashboard|onboarding)$/);
    });

    test('sign out ends the session', async ({ page }) => {
      // Sign in as the seeded user in a fresh session: signing out revokes only this session,
      // not the one in the shared storage state the other tests use.
      await loginViaPage(page, E2E_USER_EMAIL, E2E_USER_PASSWORD);
      await expect.poll(() => new URL(page.url()).pathname, { timeout: 15000 }).toBe('/dashboard');

      await page.click('[data-profile-button]');
      await page.click('[data-logout-button]:visible');
      await expect(page).toHaveURL(/\/login/, { timeout: 15000 });

      const profile = await page.request.get(`${E2E_BASE_URL}/api/user/profile`);
      expect(profile.status()).toBe(401);

      await page.goto('/dashboard');
      await expect(page).toHaveURL(/\/login/);
    });

    test('login after a soft navigation signs in via the API, never via URL params', async ({
      page,
      request,
    }) => {
      const { email, password } = await registerUser(request);
      await page.goto('/login');

      // The login module has already run in this document before the form is swapped back in.
      await page.getByTestId('forgot-password-link').click();
      await expect(page.locator('#forgot-password-form')).toBeVisible();

      const signInLink = page.getByRole('link', { name: 'allowealth Sign In' });
      await expect(signInLink).toHaveAttribute('href', '/login');
      await page.evaluate(() => {
        document.addEventListener('astro:page-load', () => {
          if (location.pathname === '/login') Reflect.set(window, 'loginSoftNavigated', true);
        });
      });
      await signInLink.click();
      await expect(page).toHaveURL(/\/login$/);
      await expect
        .poll(() => page.evaluate(() => Reflect.get(window, 'loginSoftNavigated')))
        .toBe(true);

      const signInRequest = page.waitForRequest(
        (req) => req.method() === 'POST' && req.url().endsWith('/api/auth/sign-in/email')
      );
      await submitLoginForm(page, email, password);
      await signInRequest;

      await expect
        .poll(() => new URL(page.url()).pathname, { timeout: 15000 })
        .toMatch(/^\/(dashboard|onboarding)$/);
      expect(page.url()).not.toContain('password');
    });

    test('2FA-required login reaches the verification step', async ({ page, request }) => {
      const { email, password } = await registerUser(request);

      await loginViaPage(page, email, password);
      await expect
        .poll(() => new URL(page.url()).pathname, { timeout: 15000 })
        .toMatch(/^\/(dashboard|onboarding)$/);

      // Task 4 only needs to verify the Better Auth login branch when 2FA is already enabled.
      // Task 5 covers the interactive security-management flows that enable and verify 2FA.
      markUserTwoFactorEnabled(email);

      await page.context().clearCookies();
      await page.goto('/login');

      await submitLoginForm(page, email, password);
      await expect(page).toHaveURL(/\/login\/verify-mfa/, { timeout: 15000 });
    });

    test('forgot-password request succeeds', async ({ page, request }) => {
      const { email } = await registerUser(request);

      await page.goto('/forgot-password');
      await page.fill('#email', email);
      await page.click('#forgot-password-submit-button');

      await expect(page.locator('.alert-success')).toContainText(
        'If an account exists with this email'
      );
    });

    test('reset-password page loads and accepts a valid reset token flow', async ({
      page,
      request,
    }) => {
      const { email, password } = await registerUser(request);
      const nextPassword = `${password}-reset`;

      await page.goto('/forgot-password');
      const resetRequest = await browserPost<{ status: boolean; message: string }>(
        page,
        '/api/auth/request-password-reset',
        {
          email,
          redirectTo: '/reset-password',
        },
        getCaptchaHeaders()
      );
      expect(resetRequest.ok).toBe(true);
      expect(resetRequest.json?.status).toBe(true);

      const token = getPasswordResetToken(email);
      expect(token).not.toBeNull();

      await page.goto(`/reset-password?token=${token}`);
      await expect(page.getByRole('heading', { name: 'Reset Password' })).toBeVisible();

      await page.fill('#password', nextPassword);
      await page.fill('#confirm-password', nextPassword);
      await page.click('#reset-password-submit-button');

      await expect(page).toHaveURL(/\/login\?password-reset=true/, { timeout: 15000 });
      await expect(page.locator('.alert-success')).toContainText('Password updated');

      await submitLoginForm(page, email, nextPassword);
      await expect
        .poll(() => new URL(page.url()).pathname, { timeout: 15000 })
        .toMatch(/^\/(dashboard|onboarding)$/);
    });
  });
});
