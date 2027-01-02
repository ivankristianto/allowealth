/**
 * Every sign-in that creates a session must stop at the second step when two-factor is on.
 * Google is mocked at its token and certs endpoints; Better Auth, the app middleware, the route
 * guard, OAuth consent and the API routes are real.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import { base32 } from '@better-auth/utils/base32';
import { createOTP } from '@better-auth/utils/otp';
import { and, eq, like } from 'drizzle-orm';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { db } from '@/db';
import { account, session as authSession, users, verification } from '@/db/schema';
import * as realAuthServer from '@/lib/auth/server';
import { resetCacheManager } from '@/lib/cache';
import { setTestEnv } from '@/lib/env';
import { clearRateLimitStore } from '@/lib/rate-limit';
import { mockModuleForFile } from '@/lib/test-helpers/mock-module';
import {
  CookieJar,
  createTwoFactorHarness,
  forgeTrustedDeviceCookie,
  setCookieValue,
  TEST_ENV,
  setRequiredMfaEnvironment,
  PASSWORD,
  type TestUser,
} from '../../helpers/two-factor-harness';

// Other test files replace '@/lib/auth/server' process-wide; the query string loads the real one.
const realAuthModule = await import(`@/lib/auth/server?two-factor-sign-in=${Date.now()}`);
mockModuleForFile('@/lib/auth/server', realAuthServer, () => realAuthModule);
const auth: typeof realAuthServer.auth = realAuthModule.auth;
const { authentication } = await import(`@/middleware/auth?two-factor-sign-in=${Date.now()}`);
const { routeGuard } = await import('@/middleware/route-guard');
const { GET: listSessions } = await import('@/pages/api/user/sessions');
const { POST: createAppPassword } = await import('@/pages/api/user/app-passwords/index');
const { loadSignInMethods } = await import('@/lib/settings/security-data');

const harness = createTwoFactorHarness({
  handler: (request) => auth.handler(request),
  sessionCookieName: () => realAuthModule.getSessionCookieName(),
  authentication,
  routeGuard,
  listSessions,
  createAppPassword,
});
const { call, post, enableTwoFactor, currentTotp, access, SIGNED_IN, SIGNED_OUT } = harness;

function unsignedIdToken(claims: Record<string, unknown>): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'RS256', kid: 'test' })}.${encode(claims)}.signature`;
}

let googleProfile: { sub: string; email: string } = { sub: '', email: '' };
const realFetch = globalThis.fetch;
const GOOGLE_KEY_ID = 'test-google-key';
const googleSigningKey = await generateKeyPair('RS256');
const googleJwks = {
  keys: [{ ...(await exportJWK(googleSigningKey.publicKey)), kid: GOOGLE_KEY_ID }],
};

// The callback calls only the token endpoint and decodes the id token; ID token sign-in verifies it
// against the certs endpoint, which serves a key generated here.
function mockGoogleEndpoints(): void {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith('https://www.googleapis.com/oauth2/v3/certs')) {
      return Response.json(googleJwks);
    }
    if (url.startsWith('https://oauth2.googleapis.com/token')) {
      return Response.json({
        access_token: 'mock-access-token',
        token_type: 'Bearer',
        expires_in: 3600,
        id_token: unsignedIdToken({
          iss: 'https://accounts.google.com',
          aud: 'test-google-client-id',
          sub: googleProfile.sub,
          email: googleProfile.email,
          email_verified: true,
          name: 'Two Factor Test',
        }),
      });
    }
    return realFetch(input, init);
  }) as typeof fetch;
}

async function createUserWithGoogle(): Promise<TestUser> {
  const testUser = await harness.signUp();
  await db.insert(account).values({
    id: `google-${testUser.id}`,
    accountId: `google-sub-${testUser.id}`,
    providerId: 'google',
    userId: testUser.id,
  });
  return testUser;
}

/** Start Google sign-in from this browser, then return from Google to the callback. */
async function signInWithGoogle(
  testUser: TestUser,
  jar = new CookieJar(),
  callbackURL = '/dashboard'
) {
  googleProfile = { sub: `google-sub-${testUser.id}`, email: testUser.email };
  const start = await post('/sign-in/social', jar, {
    provider: 'google',
    callbackURL,
    errorCallbackURL: '/login',
  });
  expect(start.status).toBe(200);
  const { url } = (await start.json()) as { url: string };
  const state = new URL(url).searchParams.get('state') ?? '';
  const callback = await call(
    `/callback/google?code=mock-code&state=${encodeURIComponent(state)}`,
    jar,
    { method: 'GET' }
  );
  return { jar, callback };
}

function twoFactorChallengeId(jar: CookieJar): string {
  const cookie = [...jar.header().split('; ')].find((pair) => pair.includes('two_factor='));
  return decodeURIComponent(cookie?.split('=')[1] ?? '').split('.')[0];
}

beforeAll(async () => {
  setTestEnv(TEST_ENV);
  realAuthModule.resetAuthInstance();
  mockGoogleEndpoints();
  await harness.seedMcpClient();
});

beforeEach(() => {
  realAuthModule.resetAuthInstance();
  setTestEnv(TEST_ENV);
  clearRateLimitStore();
  resetCacheManager();
});

afterAll(async () => {
  globalThis.fetch = realFetch;
  await harness.cleanup();
  realAuthModule.resetAuthInstance();
  setTestEnv(null);
});

const RETURN_PATH = '/transactions?month=2026-05';

describe('two-factor on every sign-in path', () => {
  it('signs a Google user without two-factor straight in', async () => {
    const testUser = await createUserWithGoogle();

    const { jar, callback } = await signInWithGoogle(testUser);

    expect(callback.status).toBe(302);
    expect(callback.headers.get('location')).toBe('/dashboard');
    expect(await access(jar)).toEqual(SIGNED_IN);
    expect(await harness.loginEvents(testUser.id)).toHaveLength(1);
  });

  it('stops a Google user with two-factor at the second step and grants no access', async () => {
    const testUser = await createUserWithGoogle();
    await enableTwoFactor(testUser);
    const sessionsBefore = (await harness.sessionRows(testUser.id)).length;
    const sessionCookieName = realAuthModule.getSessionCookieName();

    const { jar, callback } = await signInWithGoogle(testUser);

    expect(callback.status).toBe(302);
    expect(callback.headers.get('location')).toBe(
      `/login/verify-mfa?redirect=${encodeURIComponent('/dashboard')}`
    );
    // The session the callback created is deleted and its token never leaves the server.
    expect(setCookieValue(callback, sessionCookieName)).toBe('');
    expect(jar.get(sessionCookieName)).toBeUndefined();
    expect(jar.has('two_factor')).toBe(true);
    expect((await harness.sessionRows(testUser.id)).length).toBe(sessionsBefore);

    const pending = await call('/get-session', jar, { method: 'GET' });
    expect(await pending.json()).toBeNull();
    expect(await access(jar)).toEqual(SIGNED_OUT);

    const verify = await post('/two-factor/verify-totp', jar, {
      code: await currentTotp(testUser),
    });
    expect(verify.status).toBe(200);
    expect(await access(jar)).toEqual(SIGNED_IN);
  });

  it('returns a Google user without two-factor to the page they came from', async () => {
    const testUser = await createUserWithGoogle();

    const { jar, callback } = await signInWithGoogle(testUser, new CookieJar(), RETURN_PATH);

    expect(callback.status).toBe(302);
    expect(callback.headers.get('location')).toBe(RETURN_PATH);
    expect(await access(jar)).toEqual(SIGNED_IN);
  });

  it('carries the return path through the second step after Google', async () => {
    const testUser = await createUserWithGoogle();
    await enableTwoFactor(testUser);

    const { jar, callback } = await signInWithGoogle(testUser, new CookieJar(), RETURN_PATH);

    expect(callback.status).toBe(302);
    expect(callback.headers.get('location')).toBe(
      `/login/verify-mfa?redirect=${encodeURIComponent(RETURN_PATH)}`
    );
    expect(await access(jar)).toEqual(SIGNED_OUT);

    const verify = await post('/two-factor/verify-totp', jar, {
      code: await currentTotp(testUser),
    });
    expect(verify.status).toBe(200);
    expect(await access(jar)).toEqual(SIGNED_IN);
  });

  it('drops a return path that collapses to another host at the second step', async () => {
    const testUser = await createUserWithGoogle();
    await enableTwoFactor(testUser);

    const { callback } = await signInWithGoogle(testUser, new CookieJar(), '/.//evil.example');

    expect(callback.status).toBe(302);
    expect(callback.headers.get('location')).toBe('/login/verify-mfa');
  });

  // Better Auth skips its callbackURL check under NODE_ENV=test, so ask the check it runs in production.
  it.each(['https://evil.example/steal', '//evil.example/steal', '/\\evil.example'])(
    'treats %s as an untrusted Google callback',
    async (callbackURL) => {
      const context = await auth.$context;
      expect(context.isTrustedOrigin(RETURN_PATH, { allowRelativePaths: true })).toBe(true);
      expect(context.isTrustedOrigin(callbackURL, { allowRelativePaths: true })).toBe(false);
    }
  );

  it('accepts a backup code as the second step after Google', async () => {
    const testUser = await createUserWithGoogle();
    await enableTwoFactor(testUser);

    const { jar } = await signInWithGoogle(testUser);
    expect((await access(jar)).rest).toBe(401);

    const verify = await post('/two-factor/verify-backup-code', jar, {
      code: testUser.backupCodes?.[0],
    });
    expect(verify.status).toBe(200);
    expect((await access(jar)).rest).toBe(200);
  });

  it('stops Google ID token sign-in at the second step too', async () => {
    const testUser = await createUserWithGoogle();
    await enableTwoFactor(testUser);
    const idToken = await new SignJWT({ email: testUser.email, email_verified: true, name: 'Test' })
      .setProtectedHeader({ alg: 'RS256', kid: GOOGLE_KEY_ID })
      .setIssuer('https://accounts.google.com')
      .setAudience('test-google-client-id')
      .setSubject(`google-sub-${testUser.id}`)
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(googleSigningKey.privateKey);
    const jar = new CookieJar();

    const response = await post('/sign-in/social', jar, {
      provider: 'google',
      idToken: { token: idToken },
    });

    expect(await response.json()).toMatchObject({ twoFactorRedirect: true });
    expect(jar.get(realAuthModule.getSessionCookieName())).toBeUndefined();
    expect(await access(jar)).toEqual(SIGNED_OUT);
    expect(await harness.loginEvents(testUser.id)).toHaveLength(0);
  });

  it('keeps the password sign-in challenge', async () => {
    const testUser = await createUserWithGoogle();
    await enableTwoFactor(testUser);
    const jar = new CookieJar();

    const response = await post('/sign-in/email', jar, {
      email: testUser.email,
      password: 'correct-horse-battery-staple',
    });

    expect(await response.json()).toMatchObject({ twoFactorRedirect: true });
    expect(await access(jar)).toEqual(SIGNED_OUT);
  });

  it('links Google from settings without signing a two-factor user out', async () => {
    const testUser = await createUserWithGoogle();
    await enableTwoFactor(testUser);
    await db
      .delete(account)
      .where(and(eq(account.userId, testUser.id), eq(account.providerId, 'google')));
    googleProfile = { sub: `google-sub-${testUser.id}`, email: testUser.email };

    const start = await post('/link-social', testUser.jar, {
      provider: 'google',
      callbackURL: '/settings/security',
    });
    expect(start.status).toBe(200);
    const { url } = (await start.json()) as { url: string };
    const state = new URL(url).searchParams.get('state') ?? '';
    const callback = await call(
      `/callback/google?code=mock-code&state=${encodeURIComponent(state)}`,
      testUser.jar,
      { method: 'GET' }
    );

    expect(callback.headers.get('location')).toBe('/settings/security');
    expect((await access(testUser.jar)).rest).toBe(200);
    const linked = await db.query.account.findFirst({
      where: and(eq(account.userId, testUser.id), eq(account.providerId, 'google')),
    });
    expect(linked).toBeDefined();
    expect(await harness.loginEvents(testUser.id)).toHaveLength(0);
  });
});

describe('login activity', () => {
  it('records a password login without two-factor once, as it happens', async () => {
    const testUser = await createUserWithGoogle();

    await post('/sign-in/email', new CookieJar(), {
      email: testUser.email,
      password: 'correct-horse-battery-staple',
    });

    expect(await harness.loginEvents(testUser.id)).toHaveLength(1);
  });

  it('records nothing at the challenge and one login when the code is verified', async () => {
    const testUser = await createUserWithGoogle();
    await enableTwoFactor(testUser);
    // Setting up two-factor verifies a code with a session open; that is not a login.
    expect(await harness.loginEvents(testUser.id)).toHaveLength(0);
    const jar = new CookieJar();

    await post('/sign-in/email', jar, {
      email: testUser.email,
      password: 'correct-horse-battery-staple',
    });
    expect(await harness.loginEvents(testUser.id)).toHaveLength(0);
    await signInWithGoogle(testUser);
    expect(await harness.loginEvents(testUser.id)).toHaveLength(0);

    await post('/two-factor/verify-totp', jar, { code: await currentTotp(testUser) });
    expect(await harness.loginEvents(testUser.id)).toHaveLength(1);
  });
});

describe('trusted devices', () => {
  it('refuses trustDevice on verification and keeps challenging the next sign-in', async () => {
    const testUser = await createUserWithGoogle();
    await enableTwoFactor(testUser);
    const { jar } = await signInWithGoogle(testUser);

    const trusted = await post('/two-factor/verify-totp', jar, {
      code: await currentTotp(testUser),
      trustDevice: true,
    });

    expect(trusted.status).toBe(400);
    expect(await trusted.json()).toMatchObject({ code: 'TRUST_DEVICE_DISABLED' });
    expect(trusted.headers.getSetCookie().some((c) => c.includes('trust_device'))).toBe(false);
    expect(await access(jar)).toEqual(SIGNED_OUT);

    const backup = await post('/two-factor/verify-backup-code', jar, {
      code: testUser.backupCodes?.[0],
      trustDevice: true,
    });
    expect(backup.status).toBe(400);

    const plain = await post('/two-factor/verify-totp', jar, { code: await currentTotp(testUser) });
    expect(plain.status).toBe(200);
    expect(jar.has('trust_device')).toBe(false);

    const next = await signInWithGoogle(testUser, jar);
    expect(next.callback.headers.get('location')).toContain('/login/verify-mfa');
  });

  for (const cookieName of ['allowealth.trust_device', ' allowealth.trust_device ']) {
    it(`ignores a trust cookie a browser already holds ("${cookieName}")`, async () => {
      const testUser = await createUserWithGoogle();
      await enableTwoFactor(testUser);
      const jar = new CookieJar();
      jar.set(cookieName, await forgeTrustedDeviceCookie(testUser.id));

      const { callback } = await signInWithGoogle(testUser, jar);
      expect(callback.headers.get('location')).toContain('/login/verify-mfa');

      const password = await post('/sign-in/email', jar, {
        email: testUser.email,
        password: 'correct-horse-battery-staple',
      });
      expect(await password.json()).toMatchObject({ twoFactorRedirect: true });
      expect(await access(jar)).toEqual(SIGNED_OUT);
    });
  }
});

describe('pending challenge', () => {
  it('expires: a challenge past its lifetime cannot be completed', async () => {
    const testUser = await createUserWithGoogle();
    await enableTwoFactor(testUser);
    const { jar } = await signInWithGoogle(testUser);
    const challengeId = twoFactorChallengeId(jar);
    expect(challengeId).toStartWith('2fa-');
    await db
      .update(verification)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(like(verification.identifier, `%${challengeId}`));

    const verify = await post('/two-factor/verify-totp', jar, {
      code: await currentTotp(testUser),
    });

    expect(verify.status).toBe(401);
    expect(await access(jar)).toEqual(SIGNED_OUT);
  });

  it('cannot be replayed once completed', async () => {
    const testUser = await createUserWithGoogle();
    await enableTwoFactor(testUser);
    const { jar } = await signInWithGoogle(testUser);
    const replay = jar.copy();

    expect(
      (await post('/two-factor/verify-totp', jar, { code: await currentTotp(testUser) })).status
    ).toBe(200);
    const sessionsAfterFirst = (await harness.sessionRows(testUser.id)).length;

    const second = await post('/two-factor/verify-backup-code', replay, {
      code: testUser.backupCodes?.[0],
    });

    expect(second.status).toBe(401);
    expect((await harness.sessionRows(testUser.id)).length).toBe(sessionsAfterFirst);
    expect(await access(replay)).toEqual(SIGNED_OUT);
  });

  it('is bound to the account that signed in', async () => {
    const owner = await createUserWithGoogle();
    const other = await createUserWithGoogle();
    await enableTwoFactor(owner);
    await enableTwoFactor(other);
    const { jar } = await signInWithGoogle(owner);

    const wrongAccount = await post('/two-factor/verify-totp', jar, {
      code: await currentTotp(other),
    });
    expect(wrongAccount.status).toBe(401);
    const otherBackup = await post('/two-factor/verify-backup-code', jar, {
      code: other.backupCodes?.[0],
    });
    expect(otherBackup.status).toBe(401);
    expect(await access(jar)).toEqual(SIGNED_OUT);

    const ownCode = await post('/two-factor/verify-totp', jar, {
      code: await currentTotp(owner),
    });
    expect(ownCode.status).toBe(200);
    const signedIn = (await (await call('/get-session', jar, { method: 'GET' })).json()) as {
      user: { id: string };
    };
    expect(signedIn.user.id).toBe(owner.id);
  });
});

describe('backup codes left on the two-factor card', () => {
  it('counts the encrypted codes after setup and after one is used', async () => {
    const testUser = await createUserWithGoogle();
    await enableTwoFactor(testUser);
    const headers = new Headers({ cookie: testUser.jar.header() });

    const afterSetup = await loadSignInMethods({ id: testUser.id, workspaceId: null }, headers);
    expect(afterSetup.mfaStatus).toMatchObject({ enabled: true, backupCodesRemaining: 10 });

    const { jar } = await signInWithGoogle(testUser);
    await post('/two-factor/verify-backup-code', jar, { code: testUser.backupCodes?.[0] });

    const afterUse = await loadSignInMethods(
      { id: testUser.id, workspaceId: null },
      new Headers({ cookie: jar.header() })
    );
    expect(afterUse.mfaStatus.backupCodesRemaining).toBe(9);
  });
});

function requireMfa(generation?: string) {
  setRequiredMfaEnvironment(generation);
  realAuthModule.resetAuthInstance();
}

describe('required interactive MFA', () => {
  it('requires confirmed enrollment and a fresh sign-in when activated', async () => {
    const testUser = await harness.signUp();
    const enrollment = await post('/two-factor/enable', testUser.jar, { password: PASSWORD });
    expect(enrollment.status).toBe(200);
    expect(await access(testUser.jar)).toEqual(SIGNED_IN);

    requireMfa();
    expect(await access(testUser.jar)).toEqual(SIGNED_OUT);
    const jar = new CookieJar();
    const denied = await post('/sign-in/email', jar, { email: testUser.email, password: PASSWORD });
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({ code: 'MFA_ENROLLMENT_REQUIRED' });
    expect(await access(jar)).toEqual(SIGNED_OUT);
  });

  it('pauses registration without issuing a session', async () => {
    requireMfa();
    const jar = new CookieJar();
    const response = await post('/sign-up/email', jar, {
      email: 'required-registration@example.com',
      password: PASSWORD,
      name: 'Test',
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'MFA_SIGNUP_PAUSED' });
    expect(await access(jar)).toEqual(SIGNED_OUT);
  });

  it('redirects a linked Google user who has not enrolled to the login error', async () => {
    const testUser = await createUserWithGoogle();
    requireMfa();

    const { jar, callback } = await signInWithGoogle(testUser);
    expect(callback.status).toBe(302);
    const destination = new URL(callback.headers.get('location') ?? '', TEST_ENV.PUBLIC_URL);
    expect(destination.pathname).toBe('/login');
    expect(destination.searchParams.get('error')).toBe('MFA_ENROLLMENT_REQUIRED');
    expect(await access(jar)).toEqual(SIGNED_OUT);
  });

  it('completes required Google MFA with a verified authenticator code', async () => {
    const testUser = await createUserWithGoogle();
    await enableTwoFactor(testUser);
    requireMfa();

    const { jar, callback } = await signInWithGoogle(testUser);
    expect(callback.headers.get('location')).toBe('/login/verify-mfa?redirect=%2Fdashboard');
    expect(await access(jar)).toEqual(SIGNED_OUT);
    const verified = await post('/two-factor/verify-totp', jar, {
      code: await currentTotp(testUser),
    });
    expect(verified.status).toBe(200);
    expect(await access(jar)).toEqual(SIGNED_IN);
  });

  it('honors a backup code after password recovery while keeping MFA enrolled', async () => {
    const testUser = await harness.signUp();
    await enableTwoFactor(testUser);
    requireMfa();

    const token = 'synthetic-password-reset';
    await (
      await auth.$context
    ).internalAdapter.createVerificationValue({
      identifier: `reset-password:${token}`,
      value: testUser.id,
      expiresAt: new Date(Date.now() + 60_000),
    });
    const jar = new CookieJar();
    const newPassword = 'synthetic-new-password';
    const reset = await post('/reset-password', jar, { token, newPassword });
    expect(reset.status).toBe(200);
    expect(await access(jar)).toEqual(SIGNED_OUT);

    const primary = await post('/sign-in/email', jar, {
      email: testUser.email,
      password: newPassword,
    });
    expect(await primary.json()).toMatchObject({ twoFactorRedirect: true });
    expect(await access(jar)).toEqual(SIGNED_OUT);
    const code = testUser.backupCodes![0];
    const recovered = await post('/two-factor/verify-backup-code', jar, { code });
    expect(recovered.status).toBe(200);
    expect(await access(jar)).toEqual(SIGNED_IN);
    const disable = await post('/two-factor/disable', jar, { password: newPassword });
    expect(await disable.json()).toMatchObject({ code: 'MFA_DISABLE_FORBIDDEN' });
    const freshJar = new CookieJar();
    const nextSignIn = await post('/sign-in/email', freshJar, {
      email: testUser.email,
      password: newPassword,
    });
    expect(await nextSignIn.json()).toMatchObject({ twoFactorRedirect: true });
    const reusedCode = await post('/two-factor/verify-backup-code', freshJar, { code });
    expect(reusedCode.ok).toBe(false);
    expect(await access(freshJar)).toEqual(SIGNED_OUT);

    requireMfa('next-generation');
    expect(await access(jar)).toEqual(SIGNED_OUT);
  });
});

describe('required MFA maintenance', () => {
  it('lets an administrator replace the authenticator after backup-code recovery', async () => {
    const administrator = await harness.signUp();
    const domainUser = await db.query.users.findFirst({ where: eq(users.id, administrator.id) });
    expect(domainUser?.role).toBe('admin');
    await enableTwoFactor(administrator);
    requireMfa();

    const jar = new CookieJar();
    const credentials = { email: administrator.email, password: PASSWORD };
    expect(await (await post('/sign-in/email', jar, credentials)).json()).toMatchObject({
      twoFactorRedirect: true,
    });
    const recovered = await post('/two-factor/verify-backup-code', jar, {
      code: administrator.backupCodes![0],
    });
    expect(recovered.status).toBe(200);
    const start = await post('/two-factor/start-replacement', jar, { password: PASSWORD });
    expect(start.status).toBe(200);
    expect(start.headers.get('cache-control')).toContain('no-store');
    const { totpURI, setupToken } = (await start.json()) as { totpURI: string; setupToken: string };

    const previousAuthenticatorJar = new CookieJar();
    await post('/sign-in/email', previousAuthenticatorJar, credentials);
    const previous = await post('/two-factor/verify-totp', previousAuthenticatorJar, {
      code: await currentTotp(administrator),
    });
    expect(previous.status).toBe(200);

    const newSecret = new TextDecoder().decode(
      base32.decode(new URL(totpURI).searchParams.get('secret')!)
    );
    const code = await createOTP(newSecret).totp();
    const finish = await post('/two-factor/finish-replacement', jar, { setupToken, code });
    expect(finish.status).toBe(200);

    const next = new CookieJar();
    expect(await (await post('/sign-in/email', next, credentials)).json()).toMatchObject({
      twoFactorRedirect: true,
    });
    const verified = await post('/two-factor/verify-totp', next, { code });
    expect(verified.status).toBe(200);
    expect(await access(next)).toEqual(SIGNED_IN);
  });

  it('restores optional onboarding after rollback and keeps enrolled accounts protected', async () => {
    const unenrolled = await harness.signUp();
    const enrolled = await harness.signUp();
    await enableTwoFactor(enrolled);
    const pending = new CookieJar();
    const credentials = { email: enrolled.email, password: PASSWORD };
    const interrupted = await post('/sign-in/email', pending, credentials);
    expect(await interrupted.json()).toMatchObject({ twoFactorRedirect: true });
    const challenge = twoFactorChallengeId(pending);

    requireMfa();
    expect(await access(unenrolled.jar)).toEqual(SIGNED_OUT);
    const expiredAt = new Date(Date.now() - 60_000);
    await db
      .update(authSession)
      .set({ expiresAt: expiredAt })
      .where(eq(authSession.userId, unenrolled.id));
    await db
      .update(verification)
      .set({ expiresAt: expiredAt })
      .where(eq(verification.identifier, challenge));

    setTestEnv(TEST_ENV);
    realAuthModule.resetAuthInstance();
    expect(await access(unenrolled.jar)).toEqual(SIGNED_OUT);
    const expired = await post('/two-factor/verify-totp', pending, {
      code: await currentTotp(enrolled),
    });
    expect(expired.ok).toBe(false);
    expect(await access(pending)).toEqual(SIGNED_OUT);
    const newUser = await harness.signUp();
    expect(await access(newUser.jar)).toEqual(SIGNED_IN);
    const jar = new CookieJar();
    const login = await post('/sign-in/email', jar, { email: enrolled.email, password: PASSWORD });
    expect(await login.json()).toMatchObject({ twoFactorRedirect: true });
    expect(await access(jar)).toEqual(SIGNED_OUT);
  });
});
