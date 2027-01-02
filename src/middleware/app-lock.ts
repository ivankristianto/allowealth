import type { MiddlewareHandler } from 'astro';
import { noteRefusal } from '@/lib/events';
import {
  boundSession,
  canRecoverAppLock,
  clearAppLockRecovery,
  getAppLockGrant,
  hasPendingAppLockSignOut,
  redeemAppLockTicket,
  rememberAppLockPath,
} from '@/lib/app-lock/server';
import {
  APP_LOCK_API,
  APP_LOCK_PAGE,
  APP_LOCK_RETURN,
  APP_LOCK_TICKET,
} from '@/lib/app-lock/protocol';

const publicWhileLocked = new Set([APP_LOCK_PAGE, APP_LOCK_API, '/api/auth/sign-out']);

function noStore(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set('Cache-Control', 'private, no-store');
  headers.set('Referrer-Policy', 'no-referrer');
  return new Response(response.body, { status: response.status, headers });
}

export const appLock: MiddlewareHandler = async (context, next) => {
  if (context.isPrerendered || context.locals.appPassword) return next();
  const binding = await boundSession(context);
  if (!binding?.enabled) return next();

  const { pathname, searchParams } = context.url;
  if (publicWhileLocked.has(pathname) || pathname.startsWith('/_astro/')) return next();

  const pendingSignOut = await hasPendingAppLockSignOut(context, binding);
  if (
    !pendingSignOut &&
    (pathname === '/api/auth/passkey/generate-register-options' ||
      pathname === '/api/auth/passkey/verify-registration') &&
    (await canRecoverAppLock(context, binding))
  ) {
    const response = await next();
    if (pathname.endsWith('/verify-registration') && response.ok) clearAppLockRecovery(context);
    return noStore(response);
  }

  const ticket = context.request.method === 'GET' && searchParams.get(APP_LOCK_TICKET);
  const grant = pendingSignOut
    ? undefined
    : ticket && !pathname.startsWith('/api/')
      ? redeemAppLockTicket(binding, ticket, context.url)
      : getAppLockGrant(context, binding);
  if (grant) {
    context.locals.appLockGrant = grant;
    context.locals.appLockEntry = Boolean(ticket);
    return noStore(await next());
  }

  const documentRequest =
    context.request.headers.get('sec-fetch-mode') === 'navigate' ||
    context.request.headers.get('accept')?.includes('text/html');
  if (!pathname.startsWith('/api/') && documentRequest) {
    const key =
      context.request.method === 'GET' &&
      !ticket &&
      pathname !== '/' &&
      (pathname !== '/dashboard' || Boolean(context.url.search)) &&
      !pathname.startsWith('/login') &&
      !pathname.startsWith('/oauth')
        ? rememberAppLockPath(binding, pathname + context.url.search)
        : undefined;
    return noStore(
      context.redirect(key ? APP_LOCK_PAGE + '?' + APP_LOCK_RETURN + '=' + key : APP_LOCK_PAGE, 303)
    );
  }

  noteRefusal('APP_LOCKED');
  return noStore(
    Response.json(
      { error: { code: 'APP_LOCKED', message: 'Allowealth is locked.' } },
      {
        status: 423,
      }
    )
  );
};
