import { afterAll, beforeAll, beforeEach, describe, expect, it, mock } from 'bun:test';
import { nanoid } from 'nanoid';
import { mockModuleForFile } from '@/lib/test-helpers/mock-module';
import * as realSecondaryStorage from '@/lib/auth/secondary-storage';
import * as realAuthServer from '@/lib/auth/server';
import { CacheBackendError } from '@/lib/cache/drivers/log-error';
import type { CacheDriver, CacheSetOptions } from '@/lib/cache/types';
import { setTestEnv } from '@/lib/env';

const store = new Map<string, { value: unknown; ttl?: number }>();
let outageActive = false;

function makeToggleableDriver(): CacheDriver {
  const ensureOnline = (operation: string) => {
    if (outageActive) {
      throw new CacheBackendError(operation, 'Error: Connection closed');
    }
  };

  return {
    async get<T>(key: string): Promise<T | null> {
      ensureOnline('Get');
      const entry = store.get(key);
      return (entry?.value as T) ?? null;
    },
    async set<T>(key: string, value: T, options?: CacheSetOptions): Promise<void> {
      ensureOnline('Set');
      store.set(key, {
        value,
        ttl: options?.ttl ?? realSecondaryStorage.AUTH_DEFAULT_TTL_SECONDS,
      });
    },
    async delete(key: string): Promise<void> {
      ensureOnline('Delete');
      store.delete(key);
    },
    async readTagVersions(): Promise<null> {
      ensureOnline('ReadTagVersions');
      return null;
    },
    async invalidateByTags(): Promise<void> {
      ensureOnline('InvalidateByTags');
    },
    async increment(key: string, ttl: number): Promise<number> {
      ensureOnline('Increment');
      const next = Number(store.get(key)?.value ?? 0) + 1;
      store.set(key, { value: next, ttl });
      return next;
    },
    async getAndDelete<T>(key: string): Promise<T | null> {
      ensureOnline('GetAndDelete');
      const entry = store.get(key);
      store.delete(key);
      return (entry?.value as T) ?? null;
    },
  };
}

const strictStorage = realSecondaryStorage.createStrictAuthStorage(async () =>
  makeToggleableDriver()
);

mockModuleForFile('@/lib/auth/secondary-storage', realSecondaryStorage, () => ({
  createAuthSecondaryStorage: () => strictStorage,
}));

const TEST_ENV = {
  NODE_ENV: 'test',
  BETTER_AUTH_SECRET: 'test-secret-for-session-resilience-1234567890',
  SIGNUP_MODE: 'public',
};

const realAuthModule = await import(`@/lib/auth/server?resilience=${Date.now()}`);
mockModuleForFile('@/lib/auth/server', realAuthServer, () => realAuthModule);
const auth = realAuthModule.auth;

const { authentication } = await import(`@/middleware/auth?resilience=${Date.now()}`);

function extractSessionCookie(setCookies: string[]): { name: string; value: string; raw: string } {
  const cookieName = realAuthModule.getSessionCookieName();
  const match = setCookies
    .map((c) => c.split(';')[0])
    .find((pair) => pair.startsWith(`${cookieName}=`));
  if (!match) {
    throw new Error(`Expected ${cookieName} in Set-Cookie headers`);
  }
  const value = match.slice(cookieName.length + 1);
  return { name: cookieName, value, raw: match };
}

function createMiddlewareContext(pathname: string, cookie: { name: string; value: string }) {
  const cookies = new Map<string, string>([
    [cookie.name, cookie.value],
    ['auth_hint', '1'],
  ]);

  return {
    locals: {
      user: undefined,
      session: undefined,
      perf: undefined,
      serverTimings: undefined,
    } as App.Locals,
    request: new Request(`http://localhost${pathname}`, {
      headers: { cookie: `${cookie.name}=${cookie.value}; auth_hint=1` },
    }),
    url: new URL(`http://localhost${pathname}`),
    cookies: {
      get: (name: string) => {
        const value = cookies.get(name);
        return value ? { value } : undefined;
      },
      set: mock((name: string, value: string) => {
        cookies.set(name, value);
      }),
      delete: mock((name: string) => {
        cookies.delete(name);
      }),
    },
    isPrerendered: false,
    redirect: (location: string, status = 302) =>
      new Response(null, { status, headers: { Location: location } }),
  };
}

describe('session resilience with strict secondary storage', () => {
  beforeAll(() => {
    setTestEnv(TEST_ENV);
    realAuthModule.resetAuthInstance();
  });

  beforeEach(() => {
    setTestEnv(TEST_ENV);
    outageActive = false;
    store.clear();
  });

  afterAll(() => {
    outageActive = false;
    store.clear();
    realAuthModule.resetAuthInstance();
    setTestEnv(null);
  });

  it('preserves a valid session across a transient Redis outage and clears cookies once revoked', async () => {
    const email = `resilience-${nanoid(8).toLowerCase()}@example.com`;
    const { headers } = await auth.api.signUpEmail({
      body: { email, password: 'ResilienceTestPassword123!', name: 'Resilience User' },
      returnHeaders: true,
    });
    const sessionCookie = extractSessionCookie(headers.getSetCookie());

    // Verify secondary storage stored the session with ~7-day TTL, not 1 hour.
    const sessionEntries = [...store.entries()].filter(
      ([key]) => key.startsWith('better-auth:') && !key.includes('active-sessions-')
    );
    expect(sessionEntries.length).toBeGreaterThan(0);
    for (const [, entry] of sessionEntries) {
      expect(entry.ttl).toBeGreaterThan(60 * 60 * 24 * 6);
      expect(entry.ttl).toBeLessThanOrEqual(60 * 60 * 24 * 7);
    }

    // 1. Healthy request authenticates cleanly.
    const healthyCtx = createMiddlewareContext('/dashboard', sessionCookie);
    await authentication(healthyCtx as never, async () => new Response('ok'));
    expect(healthyCtx.locals.user).not.toBeNull();
    expect(healthyCtx.locals.session).not.toBeNull();

    const userId = healthyCtx.locals.user!.id;

    // 2. Transient Redis outage fails closed without deleting the session cookie.
    outageActive = true;
    const outageCtx = createMiddlewareContext('/dashboard', sessionCookie);
    await authentication(outageCtx as never, async () => new Response('ok'));
    expect(outageCtx.locals.user).toBeNull();
    expect(outageCtx.locals.session).toBeNull();
    expect(outageCtx.cookies.delete).not.toHaveBeenCalled();

    // 3. Once Redis recovers, the intact cookie authenticates again.
    outageActive = false;
    const recoveredCtx = createMiddlewareContext('/dashboard', sessionCookie);
    await authentication(recoveredCtx as never, async () => new Response('ok'));
    expect(recoveredCtx.locals.user?.id).toBe(userId);
    expect(recoveredCtx.locals.session).not.toBeNull();

    // 4. After sign-out, Better Auth returns no session and middleware deletes the cookies.
    await auth.api.signOut({
      headers: new Headers({ cookie: sessionCookie.raw }),
    });
    const revokedCtx = createMiddlewareContext('/dashboard', sessionCookie);
    await authentication(revokedCtx as never, async () => new Response('ok'));
    expect(revokedCtx.locals.user).toBeNull();
    expect(revokedCtx.locals.session).toBeNull();
    expect(revokedCtx.cookies.delete).toHaveBeenCalledWith(sessionCookie.name, { path: '/' });
    expect(revokedCtx.cookies.delete).toHaveBeenCalledWith('auth_hint', { path: '/' });
  });
});
