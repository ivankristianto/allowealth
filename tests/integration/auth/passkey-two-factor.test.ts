/**
 * Passkey sign-in with a software authenticator: signed assertions go through the real passkey
 * plugin, so the User Verified flag reaches the two-factor gate the way a browser's would.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import * as realAuthServer from '@/lib/auth/server';
import { resetCacheManager } from '@/lib/cache';
import { setTestEnv } from '@/lib/env';
import { clearRateLimitStore } from '@/lib/rate-limit';
import { mockModuleForFile } from '@/lib/test-helpers/mock-module';
import {
  CookieJar,
  createTwoFactorHarness,
  registerSoftwarePasskey,
  signPasskeyAssertion,
  TEST_ENV,
  type SoftwarePasskey,
} from '../../helpers/two-factor-harness';

const realAuthModule = await import(`@/lib/auth/server?passkey-two-factor=${Date.now()}`);
mockModuleForFile('@/lib/auth/server', realAuthServer, () => realAuthModule);
const auth: typeof realAuthServer.auth = realAuthModule.auth;
const { authentication } = await import(`@/middleware/auth?passkey-two-factor=${Date.now()}`);
const { routeGuard } = await import('@/middleware/route-guard');
const { GET: listSessions } = await import('@/pages/api/user/sessions');
const { POST: createAppPassword } = await import('@/pages/api/user/app-passwords/index');

const harness = createTwoFactorHarness({
  handler: (request) => auth.handler(request),
  sessionCookieName: () => realAuthModule.getSessionCookieName(),
  authentication,
  routeGuard,
  listSessions,
  createAppPassword,
});
const { call, post, access, SIGNED_IN, SIGNED_OUT } = harness;

async function signInWithPasskey(
  softwarePasskey: SoftwarePasskey,
  { userVerified, tamper = false }: { userVerified: boolean; tamper?: boolean }
) {
  const jar = new CookieJar();
  const options = await call('/passkey/generate-authenticate-options', jar, { method: 'GET' });
  expect(options.status).toBe(200);
  const { challenge } = (await options.json()) as { challenge: string };
  const assertion = await signPasskeyAssertion(softwarePasskey, challenge, { userVerified });
  if (tamper) {
    // Claim user verification after signing without it.
    const data = Buffer.from(assertion.response.authenticatorData, 'base64url');
    data[32] |= 0x04;
    assertion.response.authenticatorData = data.toString('base64url');
  }
  const response = await post('/passkey/verify-authentication', jar, { response: assertion });
  return { jar, response };
}

/** Name to value for every Set-Cookie on the response, '' for a cookie being cleared. */
function setCookies(response: Response): Record<string, string> {
  return Object.fromEntries(
    response.headers.getSetCookie().map((header) => {
      const [pair, ...attributes] = header.split(';');
      const name = pair.slice(0, pair.indexOf('='));
      const cleared = attributes.some((a) => /^\s*max-age=0\s*$/i.test(a));
      return [name, cleared ? '' : pair.slice(pair.indexOf('=') + 1)];
    })
  );
}

beforeAll(async () => {
  setTestEnv(TEST_ENV);
  realAuthModule.resetAuthInstance();
  await harness.seedMcpClient();
});

beforeEach(() => {
  realAuthModule.resetAuthInstance();
  setTestEnv(TEST_ENV);
  clearRateLimitStore();
  resetCacheManager();
});

afterAll(async () => {
  await harness.cleanup();
  realAuthModule.resetAuthInstance();
  setTestEnv(null);
});

describe('passkey sign-in with two-factor on', () => {
  it('signs in with a user-verified passkey and no second step', async () => {
    const testUser = await harness.signUp();
    await harness.enableTwoFactor(testUser);
    const softwarePasskey = await registerSoftwarePasskey(testUser.id);
    const sessionsBefore = (await harness.sessionRows(testUser.id)).length;

    const { jar, response } = await signInWithPasskey(softwarePasskey, { userVerified: true });

    expect(response.status).toBe(200);
    const body = (await response.json()) as { session: { userId: string }; user: { id: string } };
    expect(body.user.id).toBe(testUser.id);
    expect(body.session.userId).toBe(testUser.id);
    const cookies = setCookies(response);
    expect(cookies['allowealth.session_token']).toBeTruthy();
    expect(cookies['allowealth.two_factor']).toBeUndefined();
    expect((await harness.sessionRows(testUser.id)).length).toBe(sessionsBefore + 1);
    expect(await access(jar)).toEqual(SIGNED_IN);
    expect(await harness.loginEvents(testUser.id)).toHaveLength(1);
  });

  it('stops a passkey without user verification at the second step', async () => {
    const testUser = await harness.signUp();
    await harness.enableTwoFactor(testUser);
    const softwarePasskey = await registerSoftwarePasskey(testUser.id);
    const sessionsBefore = (await harness.sessionRows(testUser.id)).length;

    const { jar, response } = await signInWithPasskey(softwarePasskey, { userVerified: false });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ twoFactorRedirect: true, twoFactorMethods: ['totp'] });
    const cookies = setCookies(response);
    expect(Object.keys(cookies).sort()).toEqual([
      'allowealth.session_data',
      'allowealth.session_token',
      'allowealth.two_factor',
    ]);
    expect(cookies['allowealth.session_token']).toBe('');
    expect(cookies['allowealth.session_data']).toBe('');
    expect(cookies['allowealth.two_factor']).toBeTruthy();
    expect((await harness.sessionRows(testUser.id)).length).toBe(sessionsBefore);
    expect(await access(jar)).toEqual(SIGNED_OUT);
    expect(await harness.loginEvents(testUser.id)).toHaveLength(0);

    const verify = await post('/two-factor/verify-totp', jar, {
      code: await harness.currentTotp(testUser),
    });
    expect(verify.status).toBe(200);
    expect(await access(jar)).toEqual(SIGNED_IN);
    expect(await harness.loginEvents(testUser.id)).toHaveLength(1);
  });

  it('rejects a user-verified flag added after signing', async () => {
    const testUser = await harness.signUp();
    await harness.enableTwoFactor(testUser);
    const softwarePasskey = await registerSoftwarePasskey(testUser.id);
    const sessionsBefore = (await harness.sessionRows(testUser.id)).length;

    const { jar, response } = await signInWithPasskey(softwarePasskey, {
      userVerified: false,
      tamper: true,
    });

    expect(response.status).toBe(401);
    expect((await harness.sessionRows(testUser.id)).length).toBe(sessionsBefore);
    expect(await access(jar)).toEqual(SIGNED_OUT);
  });
});

describe('passkey sign-in with two-factor off', () => {
  it('signs in without user verification as before', async () => {
    const testUser = await harness.signUp();
    const softwarePasskey = await registerSoftwarePasskey(testUser.id);

    const { jar, response } = await signInWithPasskey(softwarePasskey, { userVerified: false });

    expect(response.status).toBe(200);
    expect(setCookies(response)['allowealth.session_token']).toBeTruthy();
    expect(await access(jar)).toEqual(SIGNED_IN);
  });
});

describe('passkeys with required interactive MFA', () => {
  it('requires verified enrollment even when the device verifies the user', async () => {
    const testUser = await harness.signUp();
    const softwarePasskey = await registerSoftwarePasskey(testUser.id);
    setTestEnv({ ...TEST_ENV, AUTH_MFA_REQUIRED_GENERATION: 'test-generation' });
    realAuthModule.resetAuthInstance();

    const { jar, response } = await signInWithPasskey(softwarePasskey, { userVerified: true });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'MFA_ENROLLMENT_REQUIRED' });
    expect(await access(jar)).toEqual(SIGNED_OUT);
  });

  it.each([true, false])(
    'applies local passkey verification (%s) after enrollment',
    async (userVerified) => {
      const testUser = await harness.signUp();
      await harness.enableTwoFactor(testUser);
      const softwarePasskey = await registerSoftwarePasskey(testUser.id);
      setTestEnv({ ...TEST_ENV, AUTH_MFA_REQUIRED_GENERATION: 'test-generation' });
      realAuthModule.resetAuthInstance();

      const { jar, response } = await signInWithPasskey(softwarePasskey, { userVerified });
      expect(response.status).toBe(200);
      if (userVerified) {
        expect(await access(jar)).toEqual(SIGNED_IN);
        return;
      }
      expect(await response.json()).toMatchObject({ twoFactorRedirect: true });
      expect(await access(jar)).toEqual(SIGNED_OUT);
      const verify = await post('/two-factor/verify-totp', jar, {
        code: await harness.currentTotp(testUser),
      });
      expect(verify.status).toBe(200);
      expect(await access(jar)).toEqual(SIGNED_IN);
    }
  );
});
