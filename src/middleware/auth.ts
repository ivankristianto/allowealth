/**
 * Authentication Middleware
 *
 * Validates the session cookie and attaches user/session data to Astro.locals.
 * Uses an in-memory cache to avoid a database round-trip on every request.
 * On failure (expired, invalid, soft-deleted user) locals are set to null
 * so downstream middleware (routeGuard) can decide what to do. Members of an
 * archived workspace are turned away here: 403 on the API, login on pages.
 *
 * Also manages the `auth_hint` cookie — a non-httpOnly indicator that allows
 * client-side scripts on static pages to detect authentication state.
 */

import type { MiddlewareHandler } from 'astro';
import { auth, AUTH_PATH_PREFIX, getSessionCookieName } from '@/lib/auth/server';
import { hydrateUser } from '@/lib/auth/hydrate-user';
import type { AuthSession, BetterAuthUser } from '@/lib/auth/types';
import { logError } from '@/lib/logger';

/** Non-httpOnly cookie for client-side auth detection on static pages */
const AUTH_HINT_COOKIE = 'auth_hint';
const AUTH_HINT_MAX_AGE = 30 * 24 * 60 * 60;
const WORKSPACE_INACTIVE_REDIRECT = '/login?error=workspace_inactive';

export const authentication: MiddlewareHandler = async (context, next) => {
  const perf = context.locals.perf;
  const authStart = performance.now();

  // appPasswordAuthentication already set locals from the Bearer token; cookies are ignored.
  if (context.locals.appPassword) {
    perf?.recordPhase('mw.auth', performance.now() - authStart);
    return next();
  }

  if (context.isPrerendered) {
    context.locals.user = null;
    context.locals.session = null;
    perf?.recordPhase('mw.auth', performance.now() - authStart);
    return next();
  }

  const sessionCookieName = getSessionCookieName();
  const sessionCookie = context.cookies.get(sessionCookieName)?.value;

  const isAuthApi = context.url.pathname.startsWith(AUTH_PATH_PREFIX);

  if (!sessionCookie) {
    context.locals.user = null;
    context.locals.session = null;
    if (!isAuthApi && context.cookies.get(AUTH_HINT_COOKIE)?.value) {
      context.cookies.delete(AUTH_HINT_COOKIE, { path: '/' });
    }
    perf?.recordPhase('mw.auth', performance.now() - authStart);
    return next();
  }

  let refreshedSetCookies: string[] = [];

  try {
    const { headers: authHeaders, response: result } = await auth.api.getSession({
      headers: context.request.headers,
      returnHeaders: true,
    });

    if (!result?.session || !result.user) {
      clearAuthenticatedLocals(context, isAuthApi, sessionCookieName);
    } else {
      const sessionUser = result.user as BetterAuthUser;
      const hydrated = await hydrateUser(sessionUser.id, sessionUser);
      const hydratedUser = hydrated?.user;

      if (!hydratedUser || hydratedUser.deletedAt) {
        clearAuthenticatedLocals(context, isAuthApi, sessionCookieName);
      } else if (hydrated.workspaceInactive && hydratedUser.role !== 'super_admin') {
        clearAuthenticatedLocals(context, isAuthApi, sessionCookieName);
        // Better Auth routes enforce this themselves and must still allow sign-out.
        if (!isAuthApi) {
          perf?.recordPhase('mw.auth', performance.now() - authStart);
          return rejectInactiveWorkspace(context);
        }
      } else {
        context.locals.session = mapSession(result.session);
        context.locals.user = hydratedUser;

        if (!isAuthApi) {
          refreshedSetCookies = authHeaders?.getSetCookie?.() ?? [];
          context.cookies.set(AUTH_HINT_COOKIE, '1', {
            path: '/',
            httpOnly: false,
            secure: import.meta.env.PROD,
            sameSite: 'lax',
            maxAge: AUTH_HINT_MAX_AGE,
          });
        }
      }
    }
  } catch (error) {
    logError('Session validation error', error);
    // Transient backend errors (e.g. Redis reconnect/timeout) must fail closed
    // for this request without wiping a potentially valid session cookie.
    context.locals.user = null;
    context.locals.session = null;
    context.locals.sessionUnchecked = true;
  }

  perf?.recordPhase('mw.auth', performance.now() - authStart);
  const response = await next();
  return appendSetCookies(response, refreshedSetCookies);
};

function appendSetCookies(response: Response, setCookies: string[]): Response {
  if (setCookies.length === 0) {
    return response;
  }

  const headers = new Headers();
  response.headers.forEach((value, key) => {
    if (key.toLowerCase() === 'set-cookie') return;
    headers.set(key, value);
  });
  for (const cookie of response.headers.getSetCookie()) {
    headers.append('Set-Cookie', cookie);
  }
  for (const cookie of setCookies) {
    headers.append('Set-Cookie', cookie);
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function clearAuthenticatedLocals(
  context: Parameters<MiddlewareHandler>[0],
  isAuthApi: boolean,
  sessionCookieName: string
): void {
  context.locals.user = null;
  context.locals.session = null;

  if (!isAuthApi) {
    context.cookies.delete(AUTH_HINT_COOKIE, { path: '/' });
    context.cookies.delete(sessionCookieName, { path: '/' });
  }
}

function rejectInactiveWorkspace(context: Parameters<MiddlewareHandler>[0]): Response {
  if (context.url.pathname.startsWith('/api/')) {
    return new Response(
      JSON.stringify({
        success: false,
        error: { message: 'This workspace has been archived', code: 'WORKSPACE_INACTIVE' },
      }),
      { status: 403, headers: { 'Content-Type': 'application/json' } }
    );
  }

  return context.redirect(WORKSPACE_INACTIVE_REDIRECT, 302);
}

function mapSession(session: Record<string, unknown>): AuthSession {
  return {
    id: String(session.id),
    userId: String(session.userId),
    token: String(session.token),
    expiresAt: new Date(session.expiresAt as string | number | Date),
    createdAt: new Date(session.createdAt as string | number | Date),
    updatedAt: new Date(session.updatedAt as string | number | Date),
    ipAddress: typeof session.ipAddress === 'string' ? session.ipAddress : null,
    userAgent: typeof session.userAgent === 'string' ? session.userAgent : null,
  };
}
