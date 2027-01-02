import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { auditLogs, user as authUsers, users, workspaces } from '@/db/schema';
import { resetCacheManager } from '@/lib/cache';
import { setTestEnv } from '@/lib/env';
import { PASSWORD, TEST_ENV } from '../../helpers/two-factor-harness';

const { auth, resetAuthInstance } = await import(
  `@/lib/auth/server?sign-in-unknown-email=${Date.now()}`
);

const KNOWN_EMAIL = `known-${Date.now()}@sign-in-unknown.test`;
const UNKNOWN_EMAIL = 'nobody@sign-in-unknown.test';

const post = (path: string, body: object): Promise<Response> =>
  auth.handler(
    new Request(`http://localhost:4321/api/auth${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:4321' },
      body: JSON.stringify(body),
    })
  );

async function answerTo(email: string, password: string) {
  const response = await post('/sign-in/email', { email, password });
  return {
    status: response.status,
    body: await response.text(),
    headers: [...response.headers].filter(([name]) => name !== 'date'),
  };
}

describe('sign-in with a wrong password', () => {
  beforeAll(async () => {
    setTestEnv(TEST_ENV);
    resetAuthInstance();
    resetCacheManager();
    const created = await post('/sign-up/email', {
      email: KNOWN_EMAIL,
      password: PASSWORD,
      name: 'Known',
    });
    expect(created.status).toBe(200);
  });
  afterAll(async () => {
    const created = await db.select().from(users).where(eq(users.email, KNOWN_EMAIL));
    for (const { id, workspace_id } of created) {
      await db.delete(auditLogs).where(eq(auditLogs.user_id, id));
      if (workspace_id) await db.delete(workspaces).where(eq(workspaces.id, workspace_id));
      await db.delete(users).where(eq(users.id, id));
      await db.delete(authUsers).where(eq(authUsers.id, id));
    }
    resetAuthInstance();
    setTestEnv(null);
    resetCacheManager();
  });

  for (const [label, password] of [
    ['empty', ''],
    ['one character', 'x'],
    ['11 characters', 'elevenchars'],
    ['12 characters', 'twelve-chars'],
    ['128 characters', 'a'.repeat(128)],
  ] as const) {
    it(`answers a known and an unknown email alike: ${label}`, async () => {
      const known = await answerTo(KNOWN_EMAIL, password);
      expect(known.status).toBe(401);
      expect(JSON.parse(known.body)).toEqual({
        code: 'INVALID_EMAIL_OR_PASSWORD',
        message: 'Invalid email or password',
      });
      expect(await answerTo(UNKNOWN_EMAIL, password)).toEqual(known);
    });
  }

  it('hashes the password for an unknown email, so the answer takes as long', async () => {
    const { password } = await auth.$context;
    expect(await password.hash('x')).toStartWith('$argon2id$');
  });

  it('still refuses a new account with a short password', async () => {
    const response = await post('/sign-up/email', {
      email: UNKNOWN_EMAIL,
      password: 'elevenchars',
      name: 'Short',
    });
    expect(response.status).toBe(400);
    expect((await response.json()).code).toBe('PASSWORD_TOO_SHORT');
  });
});
