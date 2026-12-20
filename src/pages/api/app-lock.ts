import type { APIContext, APIRoute } from 'astro';
import * as v from 'valibot';
import { isValidationError, validateBody } from '@/lib/api-utils';
import {
  beginAppLock,
  beginAppLockRecovery,
  boundSession,
  disableRecoveredAppLock,
  finishAppLock,
  getAppLockGrant,
  hasPendingAppLockSignOut,
  revokeProfile,
  revokeView,
} from '@/lib/app-lock/server';
import { APP_LOCK_GRANT, APP_LOCK_SIGN_OUT } from '@/lib/app-lock/protocol';
import { isDemoMode } from '@/lib/demo-mode';
import { getAuthBaseURL } from '@/lib/auth/base-url';
import { auth, getSessionCookieName } from '@/lib/auth/server';

const signingOut = new Set<string>();

function answer(data: object, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

function requestHasSessionCookie(context: APIContext) {
  const name = getSessionCookieName() + '=';
  return context.request.headers
    .get('cookie')
    ?.split(';')
    .some((entry) => entry.trim().startsWith(name));
}

const opaque = v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{43}$/));
const requestSchema = v.variant('operation', [
  v.object({ operation: v.literal('lock') }),
  v.object({ operation: v.literal('hide') }),
  v.object({ operation: v.literal('activity') }),
  v.object({ operation: v.literal('recovery') }),
  v.object({ operation: v.literal('recovery-disable') }),
  v.object({ operation: v.literal('sign-out') }),
  v.object({
    operation: v.literal('begin'),
    action: v.picklist(['enable', 'disable', 'unlock']),
    returnKey: v.nullish(opaque),
  }),
  v.object({
    operation: v.literal('finish'),
    attempt: opaque,
    response: v.object({
      id: v.string(),
      rawId: v.string(),
      type: v.literal('public-key'),
      response: v.object({
        clientDataJSON: v.string(),
        authenticatorData: v.string(),
        signature: v.string(),
        userHandle: v.optional(v.string()),
      }),
      authenticatorAttachment: v.optional(v.picklist(['platform', 'cross-platform'])),
      clientExtensionResults: v.object({}),
    }),
  }),
]);

export const GET: APIRoute = async (context) => {
  const binding = await boundSession(context);
  if (!binding) return answer({}, requestHasSessionCookie(context) ? 503 : 401);
  const pendingSignOut = await hasPendingAppLockSignOut(context, binding);
  if (
    context.request.headers.has(APP_LOCK_GRANT) &&
    (pendingSignOut || !binding.enabled || !getAppLockGrant(context, binding))
  ) {
    return answer({}, 423);
  }
  return answer({ enabled: binding.enabled || pendingSignOut });
};

export const POST: APIRoute = async (context) => {
  if (isDemoMode() || context.request.headers.get('origin') !== new URL(getAuthBaseURL()).origin) {
    return answer({}, 403);
  }
  const validation = await validateBody(context.request, requestSchema);
  if (isValidationError(validation)) return answer({}, 400);
  const body = validation.data;
  const binding = await boundSession(context);
  if (!binding) {
    if (body.operation !== 'sign-out') return answer({}, 401);
    if (requestHasSessionCookie(context)) return answer({}, 503);
    context.cookies.delete(APP_LOCK_SIGN_OUT, { path: '/' });
    return answer({ success: true });
  }

  if (body.operation === 'lock' || body.operation === 'hide') {
    if (body.operation === 'lock') revokeProfile(binding);
    else revokeView(context, binding);
    return answer({});
  }
  const pendingSignOut = await hasPendingAppLockSignOut(context, binding);
  if (body.operation === 'sign-out') {
    if (!pendingSignOut) return answer({}, 409);
    if (signingOut.has(binding.session)) return answer({}, 409);
    signingOut.add(binding.session);
    try {
      const result = await auth.api.signOut({ headers: context.request.headers, asResponse: true });
      if (!result.ok) return answer({}, 502);
      const session = context.locals.session;
      if (session && (await (await auth.$context).internalAdapter.findSession(session.token))) {
        return answer({}, 502);
      }
      context.cookies.delete(APP_LOCK_SIGN_OUT, { path: '/' });
      revokeProfile(binding);
      const headers = new Headers(result.headers);
      headers.set('Cache-Control', 'private, no-store');
      return new Response(result.body, { status: result.status, headers });
    } finally {
      signingOut.delete(binding.session);
    }
  }
  if (pendingSignOut) return answer({}, 423);
  if (body.operation === 'recovery-disable') {
    return answer({}, (await disableRecoveredAppLock(context, binding)) ? 200 : 403);
  }
  if (body.operation === 'recovery') {
    if (!binding.enabled) return answer({}, 409);
    await beginAppLockRecovery(context, binding);
    return answer({});
  }
  if (body.operation === 'activity') {
    return answer({}, getAppLockGrant(context, binding, true) ? 200 : 423);
  }
  if (body.operation === 'begin') {
    const options = await beginAppLock(binding, body.action, body.returnKey ?? '');
    return options ? answer(options) : answer({}, 409);
  }
  if (body.operation === 'finish') {
    const result = await finishAppLock(context, binding, body.attempt, body.response).catch(
      () => null
    );
    return result ? answer(result) : answer({}, 403);
  }
  return answer({}, 400);
};
