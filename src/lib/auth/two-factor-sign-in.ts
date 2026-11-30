import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import type { twoFactor } from 'better-auth/plugins';
import { sanitizePostAuthRedirect } from './redirect';

type TwoFactorPlugin = ReturnType<typeof twoFactor>;
type SignInHookContext = Parameters<TwoFactorPlugin['hooks']['after'][number]['matcher']>[0];

export const OAUTH_CALLBACK_PATH = '/callback/:id';
export const ID_TOKEN_SIGN_IN_PATH = '/sign-in/social';
export const PASSKEY_SIGN_IN_PATH = '/passkey/verify-authentication';
export const TWO_FACTOR_VERIFY_PAGE = '/login/verify-mfa';
export const TWO_FACTOR_COMPLETION_PATHS: ReadonlySet<string> = new Set([
  '/two-factor/verify-totp',
  '/two-factor/verify-backup-code',
  '/two-factor/verify-otp',
]);
const TRUST_DEVICE_COOKIE = 'trust_device';

// Keyed on the per-request auth context, which the passkey endpoint and the after-hooks share.
const userVerifiedPasskeySignIns = new WeakSet<object>();

/** Passkey `authentication` options: remembers sign-ins where the device checked a PIN or biometric. */
export const passkeyAuthenticationOptions = {
  afterVerification({
    ctx,
    verification,
  }: {
    ctx: { context: object };
    verification: { authenticationInfo: { userVerified: boolean } };
  }) {
    if (verification.authenticationInfo.userVerified) userVerifiedPasskeySignIns.add(ctx.context);
  },
};

// The plugin's own challenge only matches email, username and phone sign-in.
function signInSkipsTwoFactor(ctx: SignInHookContext): boolean {
  if (ctx.path === OAUTH_CALLBACK_PATH || ctx.path === ID_TOKEN_SIGN_IN_PATH) return true;
  return ctx.path === PASSKEY_SIGN_IN_PATH && !userVerifiedPasskeySignIns.has(ctx.context);
}

/** Runs the two-factor plugin's sign-in challenge after Google and unverified passkey sign-ins too. */
export function challengeTwoFactorOnEverySignIn(plugin: TwoFactorPlugin): TwoFactorPlugin {
  const [challenge, ...others] = plugin.hooks.after;
  if (!challenge || others.length > 0) {
    throw new Error('The two-factor plugin hooks changed shape; review two-factor-sign-in.ts');
  }
  return {
    ...plugin,
    hooks: {
      ...plugin.hooks,
      after: [
        {
          ...challenge,
          matcher: (ctx) => challenge.matcher(ctx) || signInSkipsTwoFactor(ctx),
        },
      ],
    },
  };
}

// Same split as better-call's parser, which trims the key, so "name =value" is still `name`.
function withoutCookie(cookieHeader: string, name: string): string {
  return cookieHeader
    .split(';')
    .filter((part) => {
      const separator = part.indexOf('=');
      return separator === -1 || part.slice(0, separator).trim() !== name;
    })
    .map((part) => part.trim())
    .filter(Boolean)
    .join('; ');
}

/**
 * The verify form never offers "trust this device", so the server refuses it too, and ignores any
 * trust cookie a browser already holds: the challenge would otherwise skip every widened path.
 */
export function refuseTrustedDevices() {
  return {
    id: 'two-factor-refuse-trusted-devices',
    hooks: {
      before: [
        {
          matcher: (ctx) =>
            TWO_FACTOR_COMPLETION_PATHS.has(ctx.path ?? '') && !!ctx.body?.trustDevice,
          handler: createAuthMiddleware(async () => {
            throw new APIError('BAD_REQUEST', {
              message: 'Trusted devices are not available',
              code: 'TRUST_DEVICE_DISABLED',
            });
          }),
        },
        {
          matcher: (ctx) => ctx.headers?.get('cookie')?.includes(TRUST_DEVICE_COOKIE) ?? false,
          handler: createAuthMiddleware(async (ctx) => {
            const name = ctx.context.createAuthCookie(TRUST_DEVICE_COOKIE).name;
            const headers = new Headers({
              cookie: withoutCookie(ctx.headers?.get('cookie') ?? '', name),
            });
            return { context: { headers } };
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}

function isTwoFactorChallenge(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { twoFactorRedirect?: unknown }).twoFactorRedirect === true
  );
}

function verifyPageFor(callbackLocation: string | null | undefined, baseURL: string): string {
  let target = '';
  if (callbackLocation) {
    const url = new URL(callbackLocation, baseURL);
    if (url.origin === new URL(baseURL).origin) {
      target = sanitizePostAuthRedirect(`${url.pathname}${url.search}`);
    }
  }
  return target
    ? `${TWO_FACTOR_VERIFY_PAGE}?redirect=${encodeURIComponent(target)}`
    : TWO_FACTOR_VERIFY_PAGE;
}

/**
 * The browser reaches the OAuth callback by redirect, so a JSON challenge would strand it.
 * Must sit after twoFactor() in the plugin list: plugin after-hooks run in array order.
 */
export function twoFactorCallbackRedirect() {
  return {
    id: 'two-factor-callback-redirect',
    hooks: {
      after: [
        {
          matcher: (ctx) => ctx.path === OAUTH_CALLBACK_PATH,
          handler: createAuthMiddleware(async (ctx) => {
            if (!isTwoFactorChallenge(ctx.context.returned)) return;
            const callbackLocation = ctx.context.responseHeaders?.get('location');
            throw ctx.redirect(verifyPageFor(callbackLocation, ctx.context.baseURL));
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}

function isSignInPath(path: string): boolean {
  return (
    path.startsWith('/sign-in/') || path === PASSKEY_SIGN_IN_PATH || path === OAUTH_CALLBACK_PATH
  );
}

/**
 * Logs a login once a session survives the challenge, or when a pending challenge is completed.
 * Must sit after twoFactor(): the challenge clears `newSession` for a provisional session.
 */
export function logCompletedSignIn(logLogin: (userId: string) => Promise<void>) {
  return {
    id: 'log-completed-sign-in',
    hooks: {
      after: [
        {
          matcher: (ctx) =>
            isSignInPath(ctx.path ?? '') || TWO_FACTOR_COMPLETION_PATHS.has(ctx.path ?? ''),
          handler: createAuthMiddleware(async (ctx) => {
            const created = ctx.context.newSession;
            if (!created) return;
            // Verifying a code with a session already open is two-factor setup, not a login.
            if (TWO_FACTOR_COMPLETION_PATHS.has(ctx.path ?? '') && ctx.context.session) return;
            await logLogin(created.user.id);
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
