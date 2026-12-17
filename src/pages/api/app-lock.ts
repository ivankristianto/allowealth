import type { APIRoute } from 'astro';
import * as v from 'valibot';
import { isValidationError, validateBody } from '@/lib/api-utils';
import {
  beginAppLock,
  beginAppLockRecovery,
  boundSession,
  finishAppLock,
  getAppLockGrant,
  revokeProfile,
  revokeView,
} from '@/lib/app-lock/server';
import { APP_LOCK_SIGN_OUT } from '@/lib/app-lock/protocol';
import { isDemoMode } from '@/lib/demo-mode';
import { getAuthBaseURL } from '@/lib/auth/base-url';

function answer(data: object, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

const opaque = v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{43}$/));
const requestSchema = v.variant('operation', [
  v.object({ operation: v.literal('lock') }),
  v.object({ operation: v.literal('hide') }),
  v.object({ operation: v.literal('activity') }),
  v.object({ operation: v.literal('recovery') }),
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
  if (!binding) return answer({}, 401);
  return answer({ enabled: binding.enabled || context.cookies.has(APP_LOCK_SIGN_OUT) });
};

export const POST: APIRoute = async (context) => {
  if (isDemoMode() || context.request.headers.get('origin') !== new URL(getAuthBaseURL()).origin) {
    return answer({}, 403);
  }
  const binding = await boundSession(context);
  if (!binding) return answer({}, 401);
  const validation = await validateBody(context.request, requestSchema);
  if (isValidationError(validation)) return answer({}, 400);
  const body = validation.data;

  if (body.operation === 'lock' || body.operation === 'hide') {
    if (body.operation === 'lock') revokeProfile(binding);
    else revokeView(context, binding);
    return answer({});
  }
  if (context.cookies.has(APP_LOCK_SIGN_OUT)) return answer({}, 423);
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
