import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import { and, eq } from 'drizzle-orm';
import { db } from '@/db';
import { auditLogs, passkey } from '@/db/schema';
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
  type TestUser,
} from '../../helpers/two-factor-harness';

const realAuthModule = await import(`@/lib/auth/server?passkey-rename=${Date.now()}`);
mockModuleForFile('@/lib/auth/server', realAuthServer, () => realAuthModule);
const auth: typeof realAuthServer.auth = realAuthModule.auth;
const { authentication } = await import(`@/middleware/auth?passkey-rename=${Date.now()}`);
const { routeGuard } = await import('@/middleware/route-guard');
const { GET: listSessions } = await import('@/pages/api/user/sessions');
const { POST: createAppPassword } = await import('@/pages/api/user/app-passwords/index');

const { call, post, signUp, cleanup } = createTwoFactorHarness({
  handler: (request) => auth.handler(request),
  sessionCookieName: () => realAuthModule.getSessionCookieName(),
  authentication,
  routeGuard,
  listSessions,
  createAppPassword,
});

const RENAME = '/passkey/update-passkey';

async function onlyPasskey(userId: string) {
  const rows = await db.select().from(passkey).where(eq(passkey.userId, userId));
  expect(rows).toHaveLength(1);
  return rows[0]!;
}

const renameEvents = (userId: string) =>
  db
    .select()
    .from(auditLogs)
    .where(
      and(
        eq(auditLogs.user_id, userId),
        eq(auditLogs.entity_type, 'passkey'),
        eq(auditLogs.action, 'update')
      )
    );

describe('renaming a passkey', () => {
  let owner: TestUser;

  beforeAll(() => {
    setTestEnv(TEST_ENV);
    realAuthModule.resetAuthInstance();
  });

  beforeEach(async () => {
    realAuthModule.resetAuthInstance();
    setTestEnv(TEST_ENV);
    clearRateLimitStore();
    resetCacheManager();
    owner = await signUp();
  });

  afterAll(async () => {
    await cleanup();
    realAuthModule.resetAuthInstance();
    setTestEnv(null);
  });

  it('stores the trimmed name, returns only id and name, and still signs in', async () => {
    const softwarePasskey = await registerSoftwarePasskey(owner.id);
    const before = await onlyPasskey(owner.id);

    const response = await post(RENAME, owner.jar, { id: before.id, name: '  Work phone  ' });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ passkey: { id: before.id, name: 'Work phone' } });
    expect(await onlyPasskey(owner.id)).toEqual({ ...before, name: 'Work phone' });

    const jar = new CookieJar();
    const options = await call('/passkey/generate-authenticate-options', jar, { method: 'GET' });
    const { challenge } = (await options.json()) as { challenge: string };
    const assertion = await signPasskeyAssertion(softwarePasskey, challenge, {
      userVerified: true,
    });
    const signIn = await post('/passkey/verify-authentication', jar, { response: assertion });
    expect(signIn.status).toBe(200);
  });

  it('records the old and new name in the audit log and nothing else about the passkey', async () => {
    await registerSoftwarePasskey(owner.id);
    const { id } = await onlyPasskey(owner.id);

    await post(RENAME, owner.jar, { id, name: 'Work phone' });

    const events = await renameEvents(owner.id);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ entity_id: id });
    expect(JSON.parse(String(events[0]!.old_value))).toEqual({ name: 'Software passkey' });
    expect(JSON.parse(String(events[0]!.new_value))).toEqual({ name: 'Work phone' });
  });

  it('records nothing when the name is saved unchanged', async () => {
    await registerSoftwarePasskey(owner.id);
    const { id, name } = await onlyPasskey(owner.id);

    const response = await post(RENAME, owner.jar, { id, name });

    expect(response.status).toBe(200);
    expect(await renameEvents(owner.id)).toHaveLength(0);
  });

  for (const [label, name, message] of [
    ['a blank name', '   ', 'Enter a name'],
    ['a name over 64 characters', 'a'.repeat(65), 'Use 64 characters or fewer'],
  ]) {
    it(`refuses ${label}`, async () => {
      await registerSoftwarePasskey(owner.id);
      const before = await onlyPasskey(owner.id);

      const response = await post(RENAME, owner.jar, { id: before.id, name });

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ code: 'INVALID_PASSKEY_NAME', message });
      expect(await onlyPasskey(owner.id)).toEqual(before);
    });
  }

  it("answers for another user's passkey exactly as for one that does not exist", async () => {
    const other = await signUp();
    await registerSoftwarePasskey(other.id);
    const before = await onlyPasskey(other.id);

    const foreign = await post(RENAME, owner.jar, { id: before.id, name: 'Mine now' });
    const missing = await post(RENAME, owner.jar, { id: 'no-such-passkey', name: 'Mine now' });

    expect(foreign.status).toBe(404);
    expect(missing.status).toBe(404);
    expect(await foreign.json()).toEqual(await missing.json());
    expect(await onlyPasskey(other.id)).toEqual(before);
    expect(await renameEvents(owner.id)).toHaveLength(0);
  });

  it('needs a session', async () => {
    await registerSoftwarePasskey(owner.id);
    const before = await onlyPasskey(owner.id);

    const response = await post(RENAME, new CookieJar(), { id: before.id, name: 'Work phone' });

    expect(response.status).toBe(401);
    expect(await onlyPasskey(owner.id)).toEqual(before);
  });

  it('is refused in demo mode', async () => {
    await registerSoftwarePasskey(owner.id);
    const before = await onlyPasskey(owner.id);
    setTestEnv({ ...TEST_ENV, DEMO_MODE: 'true' });

    const response = await post(RENAME, owner.jar, { id: before.id, name: 'Work phone' });

    expect(response.status).toBe(403);
    expect(await onlyPasskey(owner.id)).toEqual(before);
  });
});
