import type { APIContext, APIRoute } from 'astro';
import { googleFailureOf } from '@/lib/auth/google-errors';
import { auth } from '@/lib/auth/server';
import { sanitizePostAuthRedirect } from '@/lib/auth/redirect';
import { withClientIpHeader } from '@/lib/auth/client-ip';
import { recordRefusal } from '@/lib/events';

/**
 * Astro throws when the adapter cannot report a client address. Better Auth
 * then falls back to one shared rate-limit bucket and logs a warning, which
 * fails safe instead of turning every auth request into a 500.
 */
function readClientAddress(context: APIContext): string | undefined {
  try {
    return context.clientAddress;
  } catch {
    return undefined;
  }
}

function withSafeLocation(response: Response): Response {
  const location = response.headers.get('location');
  if (!location?.startsWith('/') || sanitizePostAuthRedirect(location)) return response;
  const headers = new Headers(response.headers);
  headers.set('location', '/login');
  return new Response(response.body, { status: response.status, headers });
}

const handler: APIRoute = async (context) => {
  const response = await auth.handler(
    withClientIpHeader(context.request, readClientAddress(context))
  );
  const failure = googleFailureOf(context.request, response);
  if (failure) recordRefusal(failure.operation, failure.reasonCode);
  return withSafeLocation(response);
};

export const GET = handler;
export const POST = handler;
export const PUT = handler;
export const PATCH = handler;
export const DELETE = handler;
export const OPTIONS = handler;
