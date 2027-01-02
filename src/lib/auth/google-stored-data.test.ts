import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { createMemoryDb } from '@/db/test-helpers/memory-db';
import { setTestEnv } from '@/lib/env';
import { auth, resetAuthInstance } from './server';

const BASE_URL = 'http://localhost:4321';
const PERSON = {
  sub: 'google-1',
  email: 'member@example.test',
  email_verified: true,
  name: 'Member',
};
type Row = Record<string, unknown>;

const segment = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const SIGNED_PERSON = `${segment({ alg: 'RS256' })}.${segment(PERSON)}.signature`;
const cookiesOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(';')[0])
    .join('; ');

describe('Google sign-in data', () => {
  const realFetch = globalThis.fetch;
  let store: Record<string, Row[]>;
  let handle: (path: string, body?: object, cookie?: string) => Promise<Response>;

  beforeEach(() => {
    setTestEnv({
      NODE_ENV: 'test',
      BETTER_AUTH_SECRET: 'test-better-auth-secret-0123456789abcdef',
      GOOGLE_CLIENT_ID: 'test-google-client-id',
      GOOGLE_CLIENT_SECRET: 'test-google-client-secret',
    });
    resetAuthInstance();
    const live = auth.options as BetterAuthOptions;
    store = { user: [], session: [], account: [], verification: [] };
    const testAuth = betterAuth({
      baseURL: BASE_URL,
      secret: 'test-secret-for-google-data-0123456789abcdef',
      database: memoryAdapter(store),
      emailAndPassword: { enabled: true },
      account: live.account,
      socialProviders: live.socialProviders,
      databaseHooks: { account: live.databaseHooks?.account },
    });
    handle = (path, body, cookie = '') =>
      testAuth.handler(
        new Request(`${BASE_URL}/api/auth${path}`, {
          method: body ? 'POST' : 'GET',
          headers: { 'Content-Type': 'application/json', Origin: BASE_URL, Cookie: cookie },
          body: body && JSON.stringify(body),
        })
      );
    globalThis.fetch = (async () =>
      Response.json({
        access_token: 'google-access',
        refresh_token: 'google-refresh',
        id_token: SIGNED_PERSON,
        expires_in: 3600,
        token_type: 'Bearer',
      })) as unknown as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
    setTestEnv(null);
    resetAuthInstance();
  });

  async function throughGoogle(path: string, cookie = '') {
    const start = await handle(path, { provider: 'google', callbackURL: '/dashboard' }, cookie);
    const { url } = (await start.json()) as { url: string };
    const state = new URL(url).searchParams.get('state')!;
    const jar = [cookie, cookiesOf(start)].filter(Boolean).join('; ');
    return handle(`/callback/google?code=abc&state=${encodeURIComponent(state)}`, undefined, jar);
  }

  const googleRow = () => store.account.find((row) => row.providerId === 'google');
  const keepsOnlyWhatItNeeds = () => {
    expect(googleRow()).toMatchObject({ accountId: PERSON.sub, idToken: null });
    expect(JSON.stringify(googleRow())).not.toContain(segment(PERSON));
    expect(googleRow()?.accessToken).not.toBe('google-access');
  };

  it('signs a new person in, and again later', async () => {
    const first = await throughGoogle('/sign-in/social');
    expect(first.headers.get('location')).toContain('/dashboard');
    expect(store.user).toHaveLength(1);
    keepsOnlyWhatItNeeds();

    googleRow()!.idToken = 'two';
    const second = await throughGoogle('/sign-in/social');
    expect(second.headers.get('location')).toContain('/dashboard');
    expect(store.user).toHaveLength(1);
    expect(store.session).toHaveLength(2);
    keepsOnlyWhatItNeeds();
  });

  it('connects Google to an existing account and disconnects it', async () => {
    const signUp = await handle('/sign-up/email', {
      email: PERSON.email,
      password: 'correct-horse-battery',
      name: PERSON.name,
    });
    store.user[0].emailVerified = true;
    const cookie = cookiesOf(signUp);
    await throughGoogle('/link-social', cookie);
    keepsOnlyWhatItNeeds();

    const unlinked = await handle('/unlink-account', { accountId: googleRow()!.id }, cookie);
    expect(unlinked.status).toBe(200);
    expect(googleRow()).toBeUndefined();
    expect(store.account).toHaveLength(1);
  });

  it('keeps the connection through the migration', async () => {
    const { raw } = createMemoryDb();
    raw.run(`INSERT INTO user (id, name, email, emailVerified, twoFactorEnabled, createdAt, updatedAt)
      VALUES ('u', 'Member', 'member@example.test', 1, 0, 0, 0)`);
    raw.run(`INSERT INTO account (id, accountId, providerId, userId, accessToken, idToken, createdAt, updatedAt)
      VALUES ('a', 'google-1', 'google', 'u', 'one', 'two', 0, 0)`);
    raw.run(await Bun.file('drizzle/sqlite/0024_less_sign_in_data.sql').text());
    expect(raw.query('SELECT accountId, accessToken, idToken FROM account').get()).toEqual({
      accountId: 'google-1',
      accessToken: 'one',
      idToken: null,
    });
  });
});
