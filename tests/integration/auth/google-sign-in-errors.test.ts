import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import { eq } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { db } from '@/db';
import { account, verification } from '@/db/schema';
import * as realAuthServer from '@/lib/auth/server';
import { resetCacheManager } from '@/lib/cache';
import { setTestEnv } from '@/lib/env';
import { clearRateLimitStore } from '@/lib/rate-limit';
import { mockModuleForFile } from '@/lib/test-helpers/mock-module';
import {
  BASE_URL,
  CookieJar,
  createTwoFactorHarness,
  TEST_ENV,
  type TestUser,
} from '../../helpers/two-factor-harness';

const realAuthModule = await import(`@/lib/auth/server?google-sign-in-errors=${Date.now()}`);
mockModuleForFile('@/lib/auth/server', realAuthServer, () => realAuthModule);
const { authentication } = await import(`@/middleware/auth?google-sign-in-errors=${Date.now()}`);
const { routeGuard } = await import('@/middleware/route-guard');
const { GET: listSessions } = await import('@/pages/api/user/sessions');
const { POST: createAppPassword } = await import('@/pages/api/user/app-passwords/index');

const { call, post, signUp, cleanup } = createTwoFactorHarness({
  handler: (request) => realAuthModule.auth.handler(request),
  sessionCookieName: () => realAuthModule.getSessionCookieName(),
  authentication,
  routeGuard,
  listSessions,
  createAppPassword,
});

const realFetch = globalThis.fetch;
let googleProfile = { sub: '', email: '' };
let googleAcceptsCode = true;

function fakeGoogle(): void {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith('https://oauth2.googleapis.com/token')) return realFetch(input, init);
    if (!googleAcceptsCode) return Response.json({ error: 'invalid_grant' }, { status: 400 });
    const claims = {
      iss: 'https://accounts.google.com',
      aud: 'test-google-client-id',
      email_verified: true,
      name: 'Google Test',
      ...googleProfile,
    };
    return Response.json({
      access_token: 'mock-access-token',
      token_type: 'Bearer',
      expires_in: 3600,
      id_token: `${encode({ alg: 'RS256', kid: 'test' })}.${encode(claims)}.signature`,
    });
  }) as typeof fetch;
}

const stateOf = async (start: Response) => {
  expect(start.status).toBe(200);
  return new URL(((await start.json()) as { url: string }).url).searchParams.get('state') ?? '';
};

const startSignIn = async (jar: CookieJar, errorCallbackURL = '/login') =>
  stateOf(
    await post('/sign-in/social', jar, {
      provider: 'google',
      callbackURL: '/dashboard',
      errorCallbackURL,
    })
  );

async function returnFromGoogle(jar: CookieJar, query: Record<string, string>): Promise<string> {
  const path = `/callback/google?${new URLSearchParams(query)}`;
  const response = await call(path, jar, { method: 'GET' });
  expect(response.status).toBe(302);
  const target = new URL(response.headers.get('location') ?? '', BASE_URL);
  expect(target.origin).toBe(BASE_URL);
  target.searchParams.delete('error_description');
  return `${target.pathname}${target.search}`;
}

beforeAll(() => {
  setTestEnv(TEST_ENV);
  realAuthModule.resetAuthInstance();
  fakeGoogle();
});

beforeEach(() => {
  realAuthModule.resetAuthInstance();
  setTestEnv(TEST_ENV);
  clearRateLimitStore();
  resetCacheManager();
  googleAcceptsCode = true;
  googleProfile = {
    sub: `google-sub-${nanoid(8)}`,
    email: `google-${nanoid(8).toLowerCase()}@example.com`,
  };
});

afterAll(async () => {
  globalThis.fetch = realFetch;
  await cleanup();
  realAuthModule.resetAuthInstance();
  setTestEnv(null);
});

describe('a Google sign-in that fails returns to the sign-in page with a reason', () => {
  it('when the callback has no state', async () => {
    expect(await returnFromGoogle(new CookieJar(), { code: 'mock-code' })).toBe(
      '/login?error=state_not_found'
    );
  });

  it('when the state is unknown', async () => {
    const query = { code: 'mock-code', state: 'never-issued' };
    expect(await returnFromGoogle(new CookieJar(), query)).toBe('/login?error=state_mismatch');
  });

  it('when the state has expired', async () => {
    const jar = new CookieJar();
    const state = await startSignIn(jar);
    const rows = await db.select().from(verification);
    const row = rows.find(({ value }) => value.includes(state))!;
    await db
      .update(verification)
      .set({ value: JSON.stringify({ ...JSON.parse(row.value), expiresAt: 1 }) })
      .where(eq(verification.id, row.id));

    expect(await returnFromGoogle(jar, { code: 'mock-code', state })).toBe(
      '/login?error=state_mismatch'
    );
  });

  it('when it was started in another browser', async () => {
    const state = await startSignIn(new CookieJar());
    expect(await returnFromGoogle(new CookieJar(), { code: 'mock-code', state })).toBe(
      '/login?error=state_mismatch'
    );
  });

  it('when the person cancels, and keeps the page they wanted', async () => {
    const jar = new CookieJar();
    const state = await startSignIn(jar, '/login?redirect=%2Faccounts%3Fview%3Dall');
    expect(await returnFromGoogle(jar, { error: 'access_denied', state })).toBe(
      '/login?redirect=%2Faccounts%3Fview%3Dall&error=access_denied'
    );
  });

  it('when Google refuses the code', async () => {
    googleAcceptsCode = false;
    const jar = new CookieJar();
    const state = await startSignIn(jar);
    expect(await returnFromGoogle(jar, { code: 'mock-code', state })).toBe(
      '/login?error=invalid_code'
    );
  });

  it('when the Google account is not connected', async () => {
    googleProfile.email = (await signUp()).email;
    const jar = new CookieJar();
    const state = await startSignIn(jar);
    expect(await returnFromGoogle(jar, { code: 'mock-code', state })).toBe(
      '/login?error=account_not_linked'
    );
  });

  it('when new accounts need an invitation', async () => {
    setTestEnv({ ...TEST_ENV, SIGNUP_MODE: 'invite_only' });
    const jar = new CookieJar();
    const state = await startSignIn(jar);
    expect(await returnFromGoogle(jar, { code: 'mock-code', state })).toBe(
      '/login?error=INVITATION_REQUIRED'
    );
  });
});

describe('connecting Google from Settings', () => {
  const startConnecting = async ({ jar }: TestUser) =>
    stateOf(
      await post('/link-social', jar, {
        provider: 'google',
        callbackURL: '/settings/security',
        errorCallbackURL: '/settings/security',
      })
    );

  it('returns to Settings with a reason when the email is different', async () => {
    const user = await signUp();
    const state = await startConnecting(user);
    expect(await returnFromGoogle(user.jar, { code: 'mock-code', state })).toBe(
      '/settings/security?error=email_does_not_match'
    );
  });

  it('returns to Settings with a reason when another user has that Google account', async () => {
    const [owner, other] = [await signUp(), await signUp()];
    await db.insert(account).values({
      id: `google-${owner.id}`,
      accountId: googleProfile.sub,
      providerId: 'google',
      userId: owner.id,
    });
    googleProfile.email = other.email;
    const state = await startConnecting(other);
    expect(await returnFromGoogle(other.jar, { code: 'mock-code', state })).toBe(
      '/settings/security?error=account_already_linked_to_different_user'
    );
  });
});
