/**
 * Drives sign-in and two-factor flows through the real Better Auth handler, the app's auth
 * middleware and route guard, and real API routes. Callers inject those so each test file can
 * load its own real auth module.
 */
import { expect } from 'bun:test';
import { base32 } from '@better-auth/utils/base32';
import { createOTP } from '@better-auth/utils/otp';
import type { APIRoute, MiddlewareHandler } from 'astro';
import { and, eq } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { db } from '@/db';
import {
  auditLogs,
  oauthClient,
  passkey,
  session,
  user as authUsers,
  users,
  workspaces,
} from '@/db/schema';
import { setTestEnv } from '@/lib/env';
import { getSeededMcpOAuthClients } from '@/lib/mcp-oauth';

export const BASE_URL = 'http://localhost:4321';
export function setRequiredMfaEnvironment(generation = 'test-generation'): void {
  setTestEnv({ ...TEST_ENV, AUTH_MFA_REQUIRED_GENERATION: generation });
}

export const PASSWORD = 'correct-horse-battery-staple';
export const TEST_SECRET = 'test-secret-for-two-factor-sign-in-0123456789abcdef';
export const TEST_ENV = {
  AUTH_MFA_REQUIRED_GENERATION: '',
  NODE_ENV: 'test',
  BETTER_AUTH_SECRET: TEST_SECRET,
  SIGNUP_MODE: 'public',
  PUBLIC_URL: BASE_URL,
  GOOGLE_CLIENT_ID: 'test-google-client-id',
  GOOGLE_CLIENT_SECRET: 'test-google-client-secret',
};
const MCP_CLIENT_ID = 'mcp-claude-desktop';

/** Browser-like cookie store: later Set-Cookie headers win, expired ones are dropped. */
export class CookieJar {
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

  set(name: string, value: string): void {
    this.cookies.set(name, value);
  }

  get(name: string): string | undefined {
    return this.cookies.get(name);
  }

  has(fragment: string): boolean {
    return [...this.cookies.keys()].some((name) => name.includes(fragment));
  }

  copy(): CookieJar {
    const copy = new CookieJar();
    for (const [name, value] of this.cookies) copy.set(name, value);
    return copy;
  }

  header(): string {
    return [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
  }
}

/** Value of the first Set-Cookie for `name`, '' when it is set empty, undefined when absent. */
export function setCookieValue(response: Response, name: string): string | undefined {
  const header = response.headers.getSetCookie().find((value) => value.startsWith(`${name}=`));
  return header?.split(';')[0].slice(name.length + 1);
}

export interface TestUser {
  id: string;
  email: string;
  jar: CookieJar;
  totpSecret?: string;
  backupCodes?: string[];
}

export interface HarnessDeps {
  handler: (request: Request) => Promise<Response>;
  sessionCookieName: () => string;
  authentication: MiddlewareHandler;
  routeGuard: MiddlewareHandler;
  listSessions: APIRoute;
  createAppPassword: APIRoute;
}

function middlewareContext(pathname: string, jar: CookieJar, init: RequestInit = {}) {
  const cookieHeader = jar.header();
  const request = new Request(`${BASE_URL}${pathname}`, {
    ...init,
    headers: { 'content-type': 'application/json', cookie: cookieHeader },
  });
  const values = new Map(
    cookieHeader
      .split('; ')
      .filter(Boolean)
      .map((pair) => [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)])
  );
  return {
    locals: { user: undefined, session: undefined },
    request,
    url: new URL(request.url),
    params: {},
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

async function pkceChallenge(): Promise<string> {
  const verifier = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return Buffer.from(digest).toString('base64url');
}

export function createTwoFactorHarness(deps: HarnessDeps) {
  const createdUsers: Array<{ userId: string; workspaceId: string | null }> = [];

  async function call(path: string, jar: CookieJar, init: RequestInit = {}): Promise<Response> {
    const response = await deps.handler(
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

  async function signUp(): Promise<TestUser> {
    const email = `two-factor-${nanoid(8).toLowerCase()}@example.com`;
    const jar = new CookieJar();
    const response = await post('/sign-up/email', jar, { email, password: PASSWORD, name: 'Test' });
    expect(response.status).toBe(200);
    const { user } = (await response.json()) as { user: { id: string } };
    const domainUser = await db.query.users.findFirst({ where: eq(users.id, user.id) });
    createdUsers.push({ userId: user.id, workspaceId: domainUser?.workspace_id ?? null });
    return { id: user.id, email, jar };
  }

  const currentTotp = (testUser: TestUser) => createOTP(testUser.totpSecret ?? '').totp();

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

  async function seedMcpClient(): Promise<void> {
    const seeded = getSeededMcpOAuthClients(BASE_URL).find((c) => c.clientId === MCP_CLIENT_ID)!;
    const row = {
      name: seeded.name,
      redirectUris: JSON.stringify(seeded.redirectUris),
      tokenEndpointAuthMethod: seeded.tokenEndpointAuthMethod,
      grantTypes: JSON.stringify(seeded.grantTypes),
      responseTypes: JSON.stringify(seeded.responseTypes),
      requirePKCE: seeded.requirePKCE,
    };
    await db
      .insert(oauthClient)
      .values({ id: `client-${MCP_CLIENT_ID}`, clientId: seeded.clientId, ...row })
      .onConflictDoUpdate({ target: oauthClient.clientId, set: row });
  }

  /** What this browser can reach: a page, a REST read, app-password creation, OAuth consent. */
  async function access(jar: CookieJar) {
    const pageContext = middlewareContext('/dashboard', jar);
    const page = (await deps.authentication(pageContext as never, () =>
      deps.routeGuard(pageContext as never, async () => new Response('dashboard'))
    )) as Response;

    const restContext = middlewareContext('/api/user/sessions', jar);
    const rest = (await deps.authentication(restContext as never, () =>
      deps.listSessions(restContext as never)
    )) as Response;

    const appPasswordContext = middlewareContext('/api/user/app-passwords', jar, {
      method: 'POST',
      body: JSON.stringify({ name: 'Agent', scope: 'read', expiry: '30' }),
    });
    const appPassword = (await deps.authentication(appPasswordContext as never, () =>
      deps.createAppPassword(appPasswordContext as never)
    )) as Response;

    const client = getSeededMcpOAuthClients(BASE_URL).find((c) => c.clientId === MCP_CLIENT_ID)!;
    const params = new URLSearchParams({
      client_id: MCP_CLIENT_ID,
      response_type: 'code',
      redirect_uri: client.redirectUris[0],
      scope: 'openid mcp',
      state: 'two-factor',
      prompt: 'consent',
      code_challenge: await pkceChallenge(),
      code_challenge_method: 'S256',
    });
    const authorize = await deps.handler(
      new Request(`${BASE_URL}/api/auth/oauth2/authorize?${params}`, {
        headers: { cookie: jar.header() },
      })
    );
    const consent = new URL(authorize.headers.get('location') ?? '', BASE_URL).pathname;

    return {
      page: page.status === 200 ? 'open' : (page.headers.get('location') ?? `${page.status}`),
      rest: rest.status,
      appPassword: appPassword.status,
      consent,
    };
  }

  const SIGNED_IN = { page: 'open', rest: 200, appPassword: 201, consent: '/oauth/authorize' };
  const SIGNED_OUT = {
    page: `/login?redirect=${encodeURIComponent('/dashboard')}`,
    rest: 401,
    appPassword: 401,
    consent: '/login',
  };

  const sessionRows = (userId: string) =>
    db.select().from(session).where(eq(session.userId, userId));

  const loginEvents = (userId: string) =>
    db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.user_id, userId), eq(auditLogs.action, 'login')));

  async function cleanup(): Promise<void> {
    for (const created of createdUsers.splice(0)) {
      await db.delete(auditLogs).where(eq(auditLogs.user_id, created.userId));
      if (created.workspaceId) {
        await db.delete(workspaces).where(eq(workspaces.id, created.workspaceId));
      }
      await db.delete(users).where(eq(users.id, created.userId));
      await db.delete(authUsers).where(eq(authUsers.id, created.userId));
    }
  }

  return {
    call,
    post,
    signUp,
    enableTwoFactor,
    currentTotp,
    seedMcpClient,
    access,
    SIGNED_IN,
    SIGNED_OUT,
    sessionRows,
    loginEvents,
    cleanup,
  };
}

/** A software passkey: P-256 key, stored the way the passkey plugin stores registrations. */
export interface SoftwarePasskey {
  credentialId: string;
  privateKey: CryptoKey;
  counter: number;
}

const sha256 = async (data: Uint8Array | string) =>
  new Uint8Array(
    await crypto.subtle.digest(
      'SHA-256',
      typeof data === 'string' ? new TextEncoder().encode(data) : data
    )
  );

export async function registerSoftwarePasskey(userId: string): Promise<SoftwarePasskey> {
  const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ]);
  const jwk = await crypto.subtle.exportKey('jwk', keys.publicKey);
  // COSE EC2 key as CBOR: {1: 2 (EC2), 3: -7 (ES256), -1: 1 (P-256), -2: x, -3: y}
  const cosePublicKey = Buffer.concat([
    Buffer.from([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20]),
    Buffer.from(jwk.x ?? '', 'base64url'),
    Buffer.from([0x22, 0x58, 0x20]),
    Buffer.from(jwk.y ?? '', 'base64url'),
  ]);
  const credentialId = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString(
    'base64url'
  );
  await db.insert(passkey).values({
    id: `pk-${credentialId}`,
    name: 'Software passkey',
    publicKey: cosePublicKey.toString('base64'),
    userId,
    credentialID: credentialId,
    counter: 0,
    deviceType: 'singleDevice',
    backedUp: false,
    transports: 'internal',
  });
  return { credentialId, privateKey: keys.privateKey, counter: 0 };
}

// WebCrypto signs ECDSA as raw r||s; WebAuthn carries it DER-encoded.
function rawSignatureToDer(raw: Uint8Array): Buffer {
  const integer = (bytes: Uint8Array) => {
    let start = 0;
    while (start < bytes.length - 1 && bytes[start] === 0) start++;
    const trimmed = bytes.slice(start);
    const body =
      trimmed[0] & 0x80 ? Buffer.concat([Buffer.from([0]), trimmed]) : Buffer.from(trimmed);
    return Buffer.concat([Buffer.from([0x02, body.length]), body]);
  };
  const sequence = Buffer.concat([integer(raw.slice(0, 32)), integer(raw.slice(32))]);
  return Buffer.concat([Buffer.from([0x30, sequence.length]), sequence]);
}

/** Signs a WebAuthn assertion for `challenge`, with or without the User Verified flag. */
export async function signPasskeyAssertion(
  softwarePasskey: SoftwarePasskey,
  challenge: string,
  { userVerified }: { userVerified: boolean }
) {
  softwarePasskey.counter += 1;
  const counter = Buffer.alloc(4);
  counter.writeUInt32BE(softwarePasskey.counter);
  const USER_PRESENT = 0x01;
  const USER_VERIFIED = 0x04;
  const authenticatorData = Buffer.concat([
    await sha256(new URL(BASE_URL).hostname),
    Buffer.from([USER_PRESENT | (userVerified ? USER_VERIFIED : 0)]),
    counter,
  ]);
  const clientDataJSON = JSON.stringify({ type: 'webauthn.get', challenge, origin: BASE_URL });
  const signed = Buffer.concat([authenticatorData, await sha256(clientDataJSON)]);
  const raw = new Uint8Array(
    await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, softwarePasskey.privateKey, signed)
  );
  return {
    id: softwarePasskey.credentialId,
    rawId: softwarePasskey.credentialId,
    type: 'public-key',
    response: {
      authenticatorData: authenticatorData.toString('base64url'),
      clientDataJSON: Buffer.from(clientDataJSON).toString('base64url'),
      signature: rawSignatureToDer(raw).toString('base64url'),
    },
    clientExtensionResults: {},
  };
}

/** A trust-device cookie the two-factor plugin would accept, as if issued before this change. */
export async function forgeTrustedDeviceCookie(userId: string): Promise<string> {
  const { createHMAC } = await import('@better-auth/utils/hmac');
  const { verification } = await import('@/db/schema');
  const identifier = `trust-device-${nanoid(32)}`;
  await db.insert(verification).values({
    id: nanoid(),
    identifier,
    value: userId,
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  });
  const token = await createHMAC('SHA-256', 'base64urlnopad').sign(
    TEST_SECRET,
    `${userId}!${identifier}`
  );
  const value = `${token}!${identifier}`;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(TEST_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = Buffer.from(
    await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value))
  ).toString('base64');
  return encodeURIComponent(`${value}.${signature}`);
}
