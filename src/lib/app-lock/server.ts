import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { APIContext } from 'astro';
import type { AuthenticationResponseJSON } from '@simplewebauthn/server';
import {
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import { and, eq } from 'drizzle-orm';
import { db } from '@/db';
import { passkey } from '@/db/schema/sqlite/better-auth';
import { auth, getAuthBaseURL } from '@/lib/auth/server';
import { getEnv } from '@/lib/env';
import { sanitizePostAuthRedirect } from '@/lib/auth/redirect';
import {
  APP_LOCK_GRANT,
  APP_LOCK_IDLE_MS,
  APP_LOCK_SIGN_OUT,
  APP_LOCK_TICKET,
  type AppLockAction,
} from './protocol';

const COOKIE = 'allowealth.app-lock';
const RECOVERY_COOKIE = 'allowealth.app-lock-recovery';
const RECOVERY_MS = 10 * 60 * 1000;
const CHALLENGE_MS = 2 * 60 * 1000;
const TICKET_MS = 15 * 1000;
const MAX_PENDING_PER_SESSION = 12;

interface Binding {
  account: string;
  session: string;
  profile: string;
}

interface Expiring {
  expires: number;
}

interface Pending extends Binding, Expiring {
  challenge: string;
  action: AppLockAction;
  target: string;
  verifying?: boolean;
}

type Grant = Binding & Expiring;

const pending = new Map<string, Pending>();
const grants = new Map<string, Grant>();
const tickets = new Map<string, Grant & { target: string }>();
const returnPaths = new Map<string, Grant & { target: string }>();

function token() {
  return randomBytes(32).toString('base64url');
}

function current<T extends Expiring>(map: Map<string, T>, key: string) {
  const entry = map.get(key);
  if (entry && entry.expires <= Date.now()) {
    map.delete(key);
    return undefined;
  }
  return entry;
}

function prune<T extends Expiring>(map: Map<string, T>) {
  for (const key of map.keys()) current(map, key);
}

function matches(binding: Binding, entry: Binding) {
  return (
    entry.account === binding.account &&
    entry.session === binding.session &&
    entry.profile === binding.profile
  );
}

async function signature(payload: string, name = COOKIE) {
  return createHmac('sha256', (await auth.$context).secret)
    .update(name)
    .update(payload)
    .digest();
}

export async function appLockSignOutIntent(binding: Binding) {
  return (
    await signature(
      JSON.stringify([binding.account, binding.session, binding.profile]),
      APP_LOCK_SIGN_OUT
    )
  ).toString('base64url');
}

export async function hasPendingAppLockSignOut(context: APIContext, binding: Binding) {
  const marker = context.cookies.get(APP_LOCK_SIGN_OUT)?.value;
  return Boolean(marker && marker === (await appLockSignOutIntent(binding)));
}

async function readSignedCookie(context: APIContext, name: string) {
  const cookie = context.cookies.get(name)?.value;
  if (!cookie) return undefined;
  const [payload, mac] = cookie.split('.');
  if (!payload || !mac) return undefined;
  const received = Buffer.from(mac, 'base64url');
  const expected = await signature(payload, name);
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return undefined;
  return Buffer.from(payload, 'base64url').toString();
}

async function readPreference(context: APIContext) {
  const payload = await readSignedCookie(context, COOKIE);
  if (!payload) return undefined;
  return JSON.parse(payload) as {
    profile: string;
    accounts: string[];
  };
}

export async function beginAppLockRecovery(context: APIContext, binding: Binding) {
  const ticket = Buffer.from(
    JSON.stringify({
      account: binding.account,
      profile: binding.profile,
      session: binding.session,
      created: Date.now(),
      expires: Date.now() + RECOVERY_MS,
    })
  ).toString('base64url');
  context.cookies.set(
    RECOVERY_COOKIE,
    ticket + '.' + (await signature(ticket, RECOVERY_COOKIE)).toString('base64url'),
    {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: new URL(getAuthBaseURL()).protocol === 'https:',
      maxAge: RECOVERY_MS / 1000,
    }
  );
  revokeProfile(binding);
}

export async function canRecoverAppLock(context: APIContext, binding: Binding) {
  const payload = await readSignedCookie(context, RECOVERY_COOKIE);
  if (!payload) return false;
  const ticket = JSON.parse(payload) as Binding & { created: number; expires: number };
  return (
    ticket.account === binding.account &&
    ticket.profile === binding.profile &&
    ticket.session !== binding.session &&
    ticket.expires > Date.now() &&
    (context.locals.session?.createdAt.getTime() ?? 0) >= ticket.created - 1000
  );
}

export function clearAppLockRecovery(context: APIContext) {
  context.cookies.delete(RECOVERY_COOKIE, { path: '/' });
}

export async function disableRecoveredAppLock(context: APIContext, binding: SessionBinding) {
  if (!binding.enabled || !(await canRecoverAppLock(context, binding))) return false;
  await setPreference(context, binding, false);
  revokeProfile(binding);
  clearAppLockRecovery(context);
  return true;
}

export async function boundSession(context: APIContext) {
  const session = context.locals.session;
  const account = context.locals.user?.id;
  if (!session || !account) return undefined;
  const preference = await readPreference(context);
  return {
    account,
    session: session.id,
    profile: preference?.profile ?? '',
    accounts: preference?.accounts ?? [],
    enabled: preference?.accounts.includes(account) ?? false,
  };
}

async function setPreference(
  context: APIContext,
  binding: Awaited<ReturnType<typeof boundSession>> & Binding,
  enabled: boolean
) {
  const accounts = enabled
    ? [...new Set([...binding.accounts, binding.account])]
    : binding.accounts.filter((account) => account !== binding.account);
  const payload = Buffer.from(
    JSON.stringify({
      profile: binding.profile || token(),
      accounts,
    })
  ).toString('base64url');
  context.cookies.set(COOKIE, payload + '.' + (await signature(payload)).toString('base64url'), {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: new URL(getAuthBaseURL()).protocol === 'https:',
    maxAge: 365 * 24 * 60 * 60,
  });
}

function rpId() {
  return getEnv('RP_ID') ?? new URL(getAuthBaseURL()).hostname;
}

type SessionBinding = NonNullable<Awaited<ReturnType<typeof boundSession>>>;

export function rememberAppLockPath(binding: Binding, path: string) {
  const safePath = sanitizePostAuthRedirect(path);
  if (!safePath || safePath.length > 2048) return;
  prune(returnPaths);
  if (returnPaths.size >= 256) return;
  const key = token();
  returnPaths.set(key, { ...binding, target: safePath, expires: Date.now() + 10 * 60 * 1000 });
  return key;
}

export async function beginAppLock(
  binding: SessionBinding,
  action: AppLockAction,
  returnKey: string
) {
  if (binding.enabled === (action === 'enable')) return null;
  const credentials = await db
    .select({ id: passkey.credentialID })
    .from(passkey)
    .where(eq(passkey.userId, binding.account));
  if (credentials.length === 0) return null;
  const options = await generateAuthenticationOptions({
    rpID: rpId(),
    allowCredentials: credentials,
    userVerification: 'required',
    timeout: CHALLENGE_MS,
  });
  prune(pending);
  const count = [...pending.values()].filter((value) => matches(binding, value)).length;
  if (count >= MAX_PENDING_PER_SESSION) return null;
  const attempt = token();
  const route = current(returnPaths, returnKey);
  pending.set(attempt, {
    ...binding,
    challenge: options.challenge,
    action,
    target: route && matches(binding, route) ? route.target : '',
    expires: Date.now() + CHALLENGE_MS,
  });
  return { attempt, options };
}

export async function finishAppLock(
  context: APIContext,
  binding: SessionBinding,
  attempt: string,
  response: AuthenticationResponseJSON
) {
  const request = current(pending, attempt);
  if (!request || request.verifying || !matches(binding, request)) return null;
  request.verifying = true;
  try {
    return await completeVerification(context, binding, attempt, request, response);
  } finally {
    pending.delete(attempt);
  }
}

async function completeVerification(
  context: APIContext,
  binding: SessionBinding,
  attempt: string,
  request: Pending,
  response: AuthenticationResponseJSON
) {
  if (binding.enabled === (request.action === 'enable')) return null;

  const [credential] = await db
    .select()
    .from(passkey)
    .where(and(eq(passkey.userId, binding.account), eq(passkey.credentialID, response.id)));
  if (!credential) return null;
  const result = await verifyAuthenticationResponse({
    response,
    expectedChallenge: request.challenge,
    expectedOrigin: new URL(getAuthBaseURL()).origin,
    expectedRPID: rpId(),
    requireUserVerification: true,
    credential: {
      id: credential.credentialID,
      publicKey: new Uint8Array(Buffer.from(credential.publicKey, 'base64')),
      counter: credential.counter,
    },
  });
  if (!result.verified || !result.authenticationInfo.userVerified) return null;
  const updated = await db
    .update(passkey)
    .set({ counter: result.authenticationInfo.newCounter })
    .where(and(eq(passkey.id, credential.id), eq(passkey.counter, credential.counter)))
    .returning({ id: passkey.id });
  if (!updated.length || current(pending, attempt) !== request) return null;

  if (request.action !== 'unlock') {
    revokeProfile(binding);
    await setPreference(context, binding, request.action === 'enable');
    return {};
  }

  prune(tickets);
  const ticket = token();
  const target =
    request.target || (context.locals.user?.role === 'super_admin' ? '/admin' : '/dashboard');
  tickets.set(ticket, { ...binding, target, expires: Date.now() + TICKET_MS });
  return { ticket, target };
}

export function redeemAppLockTicket(binding: Binding, key: string, requestURL: URL) {
  const ticket = current(tickets, key);
  if (!ticket || !matches(binding, ticket)) return;
  const expected = new URL(ticket.target, requestURL.origin);
  const actual = new URL(requestURL);
  actual.searchParams.delete(APP_LOCK_TICKET);
  if (
    actual.pathname !== expected.pathname ||
    actual.searchParams.toString() !== expected.searchParams.toString()
  )
    return;
  tickets.delete(key);
  prune(grants);
  const grant = token();
  grants.set(grant, { ...binding, expires: Date.now() + APP_LOCK_IDLE_MS });
  return grant;
}

export function getAppLockGrant(context: APIContext, binding: Binding, refresh = false) {
  const key = context.request.headers.get(APP_LOCK_GRANT) ?? '';
  const grant = current(grants, key);
  if (!grant || !matches(binding, grant)) return;
  if (refresh) grant.expires = Date.now() + APP_LOCK_IDLE_MS;
  return key;
}

export function revokeProfile(binding: Binding) {
  for (const map of [grants, tickets, pending]) {
    for (const [key, value] of map) {
      if (
        value.account === binding.account &&
        (binding.profile ? value.profile === binding.profile : value.session === binding.session)
      ) {
        map.delete(key);
      }
    }
  }
}

export function revokeView(context: APIContext, binding: Binding) {
  const key = getAppLockGrant(context, binding);
  if (key) grants.delete(key);
}
