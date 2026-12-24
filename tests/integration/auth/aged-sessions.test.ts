import { afterAll, beforeAll, beforeEach, describe, expect, it, spyOn } from 'bun:test';
import type { APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { session as authSession } from '@/db/schema';
import * as realSecondaryStorage from '@/lib/auth/secondary-storage';
import * as realAuthServer from '@/lib/auth/server';
import { MemoryDriver } from '@/lib/cache/drivers/memory';
import { setTestEnv } from '@/lib/env';
import { clearRateLimitStore } from '@/lib/rate-limit';
import { mockModuleForFile } from '@/lib/test-helpers/mock-module';
import {
  BASE_URL,
  CookieJar,
  createTwoFactorHarness,
  PASSWORD,
  TEST_ENV,
  type TestUser,
} from '../../helpers/two-factor-harness';

const DAY_MS = 24 * 60 * 60 * 1000;

let secondaryStorage: ReturnType<typeof realSecondaryStorage.createAuthSecondaryStorage>;
mockModuleForFile('@/lib/auth/secondary-storage', realSecondaryStorage, () => ({
  createAuthSecondaryStorage: () => secondaryStorage,
}));

const realAuthModule = await import(`@/lib/auth/server?aged-sessions=${Date.now()}`);
mockModuleForFile('@/lib/auth/server', realAuthServer, () => realAuthModule);
const auth: typeof realAuthServer.auth = realAuthModule.auth;
const { authentication } = await import(`@/middleware/auth?aged-sessions=${Date.now()}`);
const { routeGuard } = await import('@/middleware/route-guard');
const { GET, DELETE, POST } = await import('@/pages/api/user/sessions');
const { POST: createAppPassword } = await import('@/pages/api/user/app-passwords/index');
const { loadSessions } = await import('@/lib/settings/security-data');

const harness = createTwoFactorHarness({
  handler: (request) => auth.handler(request),
  sessionCookieName: () => realAuthModule.getSessionCookieName(),
  authentication,
  routeGuard,
  listSessions: GET,
  createAppPassword,
});

async function request(route: APIRoute, jar: CookieJar, method = 'GET', body?: unknown) {
  const name: string = realAuthModule.getSessionCookieName();
  const locals: Record<string, unknown> = {};
  const context = {
    locals,
    request: new Request(`${BASE_URL}/api/user/sessions`, {
      method,
      headers: { cookie: jar.header(), 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    }),
    url: new URL(`${BASE_URL}/api/user/sessions`),
    cookies: {
      get: (key: string) => (key === name && jar.get(key) ? { value: jar.get(key) } : undefined),
      set: () => {},
      delete: () => {},
    },
  };
  return (await authentication(context as never, () => route(context as never))) as Response;
}

async function signInAgain(user: TestUser): Promise<CookieJar> {
  const jar = new CookieJar();
  const response = await harness.post('/sign-in/email', jar, {
    email: user.email,
    password: PASSWORD,
  });
  expect(response.status).toBe(200);
  return jar;
}

async function ageSessions(userId: string): Promise<void> {
  const createdAt = new Date(Date.now() - 2 * DAY_MS);
  await db.update(authSession).set({ createdAt }).where(eq(authSession.userId, userId));
  for (const { token } of await harness.sessionRows(userId)) {
    const stored = await secondaryStorage?.get(token);
    if (!stored) continue;
    const copy = JSON.parse(stored);
    copy.session.createdAt = createdAt;
    await secondaryStorage?.set(token, JSON.stringify(copy));
  }
}

async function listed(jar: CookieJar) {
  const response = await request(GET, jar);
  expect(response.status).toBe(200);
  const body = await response.text();
  return {
    body,
    sessions: JSON.parse(body).data.sessions as Array<{ id: string; isCurrent: boolean }>,
  };
}

describe.each([['database only'], ['database and secondary storage']])(
  'sessions older than a day, %s',
  (storage) => {
    beforeAll(() => {
      setTestEnv(TEST_ENV);
      const driver = new MemoryDriver();
      secondaryStorage =
        storage === 'database only'
          ? undefined
          : realSecondaryStorage.createStrictAuthStorage(async () => driver);
      realAuthModule.resetAuthInstance();
    });

    beforeEach(() => clearRateLimitStore());

    afterAll(async () => {
      await harness.cleanup();
      realAuthModule.resetAuthInstance();
      setTestEnv(null);
    });

    it('lists them with this device first and signs another device out', async () => {
      const user = await harness.signUp();
      const otherJar = await signInAgain(user);
      await ageSessions(user.id);

      const { sessions, body } = await listed(user.jar);
      expect(sessions.map((s) => s.isCurrent)).toEqual([true, false]);
      for (const { token } of await harness.sessionRows(user.id)) {
        expect(body).not.toContain(token);
      }

      const current = await request(DELETE, user.jar, 'DELETE', { id: sessions[0].id });
      expect(current.status).toBe(400);
      const revoked = await request(DELETE, user.jar, 'DELETE', { id: sessions[1].id });
      expect(revoked.status).toBe(200);

      expect((await request(GET, otherJar)).status).toBe(401);
      expect((await listed(user.jar)).sessions.map((s) => s.id)).toEqual([sessions[0].id]);
    });

    it('signs every other device out', async () => {
      const user = await harness.signUp();
      const otherJars = [await signInAgain(user), await signInAgain(user)];
      await ageSessions(user.id);

      expect((await request(POST, user.jar, 'POST')).status).toBe(200);

      for (const jar of otherJars) expect((await request(GET, jar)).status).toBe(401);
      expect((await listed(user.jar)).sessions).toHaveLength(1);
    });

    it('answers for a foreign or expired session as for one that does not exist', async () => {
      const user = await harness.signUp();
      await signInAgain(user);
      await ageSessions(user.id);
      const [current, expired] = (await listed(user.jar)).sessions;
      await db
        .update(authSession)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(authSession.id, expired.id));
      const stranger = await harness.signUp();
      const [foreign] = await harness.sessionRows(stranger.id);

      expect((await listed(user.jar)).sessions.map((s) => s.id)).toEqual([current.id]);
      const answers = await Promise.all(
        [foreign.id, expired.id, 'missing'].map(async (id) => {
          const response = await request(DELETE, user.jar, 'DELETE', { id });
          return { status: response.status, body: await response.text() };
        })
      );
      expect(answers[2].status).toBe(404);
      expect(answers[0]).toEqual(answers[2]);
      expect(answers[1]).toEqual(answers[2]);
      expect((await request(GET, stranger.jar)).status).toBe(200);
    });
  }
);

describe('loadSessions', () => {
  it('returns null when the sessions cannot be read', async () => {
    setTestEnv(TEST_ENV);
    const { internalAdapter } = await auth.$context;
    const listSessions = spyOn(internalAdapter, 'listSessions').mockRejectedValue(
      new Error('storage down')
    );
    expect(await loadSessions('user-1', 'token')).toBeNull();
    listSessions.mockRestore();
    realAuthModule.resetAuthInstance();
    setTestEnv(null);
  });
});
