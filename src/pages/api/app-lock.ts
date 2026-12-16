import type { APIRoute } from 'astro';
import type { AuthenticationResponseJSON } from '@simplewebauthn/server';
import {
  beginAppLock,
  boundSession,
  finishAppLock,
  getAppLockGrant,
  revokeProfile,
  revokeView,
} from '@/lib/app-lock/server';
import type { AppLockAction } from '@/lib/app-lock/protocol';
import { isDemoMode } from '@/lib/demo-mode';
import { getAuthBaseURL } from '@/lib/auth/base-url';

function answer(data: object, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

export const POST: APIRoute = async (context) => {
  if (isDemoMode() || context.request.headers.get('origin') !== new URL(getAuthBaseURL()).origin) {
    return answer({}, 403);
  }
  const binding = await boundSession(context);
  if (!binding) return answer({}, 401);
  const body: unknown = await context.request.json().catch(() => null);
  if (!body || typeof body !== 'object' || !('operation' in body)) return answer({}, 400);

  if (body.operation === 'lock' || body.operation === 'hide') {
    if (body.operation === 'lock') revokeProfile(binding);
    else revokeView(context, binding);
    return answer({});
  }
  if (body.operation === 'activity') {
    return answer({}, getAppLockGrant(context, binding, true) ? 200 : 423);
  }
  if (body.operation === 'begin' && 'action' in body) {
    const actions: AppLockAction[] = ['enable', 'disable', 'unlock'];
    if (!actions.includes(body.action as AppLockAction)) return answer({}, 400);
    const returnKey =
      'returnKey' in body && typeof body.returnKey === 'string' ? body.returnKey : '';
    const options = await beginAppLock(binding, body.action as AppLockAction, returnKey);
    return options ? answer(options) : answer({}, 409);
  }
  if (
    body.operation === 'finish' &&
    'attempt' in body &&
    'response' in body &&
    typeof body.attempt === 'string' &&
    body.response &&
    typeof body.response === 'object' &&
    'id' in body.response &&
    typeof body.response.id === 'string'
  ) {
    const result = await finishAppLock(
      context,
      binding,
      body.attempt,
      body.response as AuthenticationResponseJSON
    ).catch(() => null);
    return result ? answer(result) : answer({}, 403);
  }
  return answer({}, 400);
};
