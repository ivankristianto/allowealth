/**
 * Every sign-in that creates a session must stop at the second step when two-factor is on.
 * Google is mocked at its token endpoint; Better Auth, the app middleware and an API route are real.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import { base32 } from '@better-auth/utils/base32';
import { createOTP } from '@better-auth/utils/otp';
import { and, eq } from 'drizzle-orm';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { nanoid } from 'nanoid';
import { db } from '@/db';
import { account, session, user as authUsers, users, workspaces } from '@/db/schema';
import * as realAuthServer from '@/lib/auth/server';
import { resetCacheManager } from '@/lib/cache';
import { setTestEnv } from '@/lib/env';
import { clearRateLimitStore } from '@/lib/rate-limit';
import { mockModuleForFile } from '@/lib/test-helpers/mock-module';

const BASE_URL = 'http://localhost:4321';
const PASSWORD = 'correct-horse-battery-staple';
const TEST_ENV = {
  NODE_ENV: 'test',
  BETTER_AUTH_SECRET: 'test-secret-for-two-factor-sign-in-0123456789abcdef',
  SIGNUP_MODE: 'public',
  PUBLIC_URL: BASE_URL,
  GOOGLE_CLIENT_ID: 'test-google-client-id',
  GOOGLE_CLIENT_SECRET: 'test-google-client-secret',
};

// Other test files replace '@/lib/auth/server' process-wide; the query string loads the real one.
const realAuthModule = await import(`@/lib/auth/server?two-factor-sign-in=${Date.now()}`);
mockModuleForFile('@/lib/auth/server', realAuthServer, () => realAuthModule);
const auth: typeof realAuthServer.auth = realAuthModule.auth;
const { authentication } = await import(`@/middleware/auth?two-factor-sign-in=${Date.now()}`);
const { GET: listSessionsRoute } = await import('@/pages/api/user/sessions');
const { loadSignInMethods } = await import('@/lib/settings/security-data');

/** Browser-like cookie store: later Set-Cookie headers win, expired ones are dropped. */
class CookieJar {
  private readonly cookies = new Map<string, string>();

  absorb(response: Response): void {
    for (const header of response.headers.getSetCookie()) {
      const [pair, ...attributes] = header.split(';');
      const separator = pair.indexOf('=');
      const name = pair.slice(0, separator).trim();
      const value = pair.slice(separator + 1).trim();
      const expired = attributes.some((attribute) => /^\s*max-age=0\s*$/i.test(attribute));
      if (expired || value === '') this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  get(name: string): string | undefined {
    return this.cookies.get(name);
  }

  has(fragment: string): boolean {
    return [...this.cookies.keys()].some((name) => name.includes(fragment));
  }

  header(): string {
    return [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
  }
}

function setCookieValue(response: Response, name: string): string | undefined {
  const header = response.headers.getSetCookie().find((value) => value.startsWith(`${name}=`));
  return header?.split(';')[0].slice(name.length + 1);
}

async function call(path: string, jar: CookieJar, init: RequestInit = {}): Promise<Response> {
  const response = await auth.handler(
    new Request(`${BASE_URL}/api/auth${path}`, {
      ...init,
      headers: {
        origin: BASE_URL,
        'content-type': 'application/json',
        cookie: jar.header(),
        ...init.headers,
      },
    })
  );
  jar.absorb(response);
  return response;
}

const post = (path: string, jar: CookieJar, body: unknown) =>
  call(path, jar, { method: 'POST', body: JSON.stringify(body) });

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

interface TestUser {
  id: string;
  email: string;
  jar: CookieJar;
  totpSecret?: string;
  backupCodes?: string[];
}

const createdUsers: Array<{ userId: string; workspaceId: string | null }> = [];

async function createUserWithGoogle(): Promise<TestUser> {
  const email = `two-factor-${nanoid(8).toLowerCase()}@example.com`;
  const jar = new CookieJar();
  const response = await post('/sign-up/email', jar, { email, password: PASSWORD, name: 'Test' });
  expect(response.status).toBe(200);
  const { user } = (await response.json()) as { user: { id: string } };
  const domainUser = await db.query.users.findFirst({ where: eq(users.id, user.id) });
  createdUsers.push({ userId: user.id, workspaceId: domainUser?.workspace_id ?? null });
  await db.insert(account).values({
    id: `google-${user.id}`,
    accountId: `google-sub-${user.id}`,
    providerId: 'google',
    userId: user.id,
  });
  return { id: user.id, email, jar };
}

async function enableTwoFactor(testUser: TestUser): Promise<void> {
  const enable = await post('/two-factor/enable', testUser.jar, { password: PASSWORD });
  expect(enable.status).toBe(200);
  const { totpURI, backupCodes } = (await enable.json()) as {
    totpURI: string;
    backupCodes: string[];
  };
  const encodedSecret = new URL(totpURI).searchParams.get('secret') ?? '';
  testUser.totpSecret = new TextDecoder().decode(base32.decode(encodedSecret));
  testUser.backupCodes = backupCodes;

  const verify = await post('/two-factor/verify-totp', testUser.jar, {
    code: await currentTotp(testUser),
  });
  expect(verify.status).toBe(200);
}

const currentTotp = (testUser: TestUser) => createOTP(testUser.totpSecret ?? '').totp();

/** Start Google sign-in from a fresh browser, then return from Google to the callback. */
async function signInWithGoogle(testUser: TestUser, jar = new CookieJar()) {
  googleProfile = { sub: `google-sub-${testUser.id}`, email: testUser.email };
  const start = await post('/sign-in/social', jar, {
    provider: 'google',
    callbackURL: '/dashboard',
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

function middlewareContext(pathname: string, jar: CookieJar) {
  const cookieHeader = jar.header();
  const request = new Request(`${BASE_URL}${pathname}`, { headers: { cookie: cookieHeader } });
  const values = new Map(
    cookieHeader
      .split('; ')
      .filter(Boolean)
      .map((pair) => [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)])
  );
  return {
    locals: { user: undefined, session: undefined } as unknown as App.Locals,
    request,
    url: new URL(request.url),
    isPrerendered: false,
    cookies: {
      get: (name: string) => (values.has(name) ? { value: values.get(name) } : undefined),
      set: () => {},
      delete: () => {},
    },
    redirect: (location: string, status = 302) =>
      new Response(null, { status, headers: { Location: location } }),
  };
}

/** Real auth middleware, then a real API route that needs a signed-in user. */
async function callSessionsApi(jar: CookieJar): Promise<Response> {
  const context = middlewareContext('/api/user/sessions', jar);
  return authentication(context as never, () =>
    listSessionsRoute(context as never)
  ) as Promise<Response>;
}

async function sessionRowsFor(userId: string) {
  return db.select().from(session).where(eq(session.userId, userId));
}

beforeAll(() => {
  setTestEnv(TEST_ENV);
  realAuthModule.resetAuthInstance();
  mockGoogleEndpoints();
});

beforeEach(() => {
  setTestEnv(TEST_ENV);
  clearRateLimitStore();
  resetCacheManager();
});

afterAll(async () => {
  globalThis.fetch = realFetch;
  for (const created of createdUsers.splice(0)) {
    if (created.workspaceId) {
      await db.delete(workspaces).where(eq(workspaces.id, created.workspaceId));
    }
    await db.delete(users).where(eq(users.id, created.userId));
    await db.delete(authUsers).where(eq(authUsers.id, created.userId));
  }
  realAuthModule.resetAuthInstance();
  setTestEnv(null);
});

describe('two-factor on every sign-in path', () => {
  it('signs a Google user without two-factor straight in', async () => {
    const testUser = await createUserWithGoogle();

    const { jar, callback } = await signInWithGoogle(testUser);

    expect(callback.status).toBe(302);
    expect(callback.headers.get('location')).toBe('/dashboard');
    expect(jar.has('session_token')).toBe(true);
    expect((await callSessionsApi(jar)).status).toBe(200);
  });

  it('stops a Google user with two-factor at the second step and grants no access', async () => {
    const testUser = await createUserWithGoogle();
    await enableTwoFactor(testUser);
    const sessionsBefore = (await sessionRowsFor(testUser.id)).length;
    const sessionCookieName = realAuthModule.getSessionCookieName();

    const { jar, callback } = await signInWithGoogle(testUser);

    expect(callback.status).toBe(302);
    expect(callback.headers.get('location')).toBe(
      `/login/verify-mfa?redirect=${encodeURIComponent('/dashboard')}`
    );
    expect(jar.get(sessionCookieName)).toBeUndefined();
    expect(jar.has('two_factor')).toBe(true);
    expect((await sessionRowsFor(testUser.id)).length).toBe(sessionsBefore);

    // The pending two-factor cookie alone opens neither Better Auth nor the app API.
    const pending = await call('/get-session', jar, { method: 'GET' });
    expect(await pending.json()).toBeNull();
    expect((await callSessionsApi(jar)).status).toBe(401);

    // The session the callback created is gone server-side and its token never left the server.
    expect(setCookieValue(callback, sessionCookieName)).toBe('');

    const verify = await post('/two-factor/verify-totp', jar, {
      code: await currentTotp(testUser),
    });
    expect(verify.status).toBe(200);
    expect(jar.get(sessionCookieName)).toBeTruthy();
    expect((await callSessionsApi(jar)).status).toBe(200);
  });

  it('accepts a backup code as the second step after Google', async () => {
    const testUser = await createUserWithGoogle();
    await enableTwoFactor(testUser);

    const { jar } = await signInWithGoogle(testUser);
    expect((await callSessionsApi(jar)).status).toBe(401);

    const verify = await post('/two-factor/verify-backup-code', jar, {
      code: testUser.backupCodes?.[0],
    });
    expect(verify.status).toBe(200);
    expect((await callSessionsApi(jar)).status).toBe(200);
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
    expect((await callSessionsApi(jar)).status).toBe(401);
  });

  it('keeps the password sign-in challenge', async () => {
    const testUser = await createUserWithGoogle();
    await enableTwoFactor(testUser);
    const jar = new CookieJar();

    const response = await post('/sign-in/email', jar, {
      email: testUser.email,
      password: PASSWORD,
    });

    expect(await response.json()).toMatchObject({ twoFactorRedirect: true });
    expect((await callSessionsApi(jar)).status).toBe(401);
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
    expect((await callSessionsApi(testUser.jar)).status).toBe(200);
    const linked = await db.query.account.findFirst({
      where: and(eq(account.userId, testUser.id), eq(account.providerId, 'google')),
    });
    expect(linked).toBeDefined();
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
