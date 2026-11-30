import type { BetterAuthPlugin } from 'better-auth';
import { createAuthMiddleware } from 'better-auth/api';
import type { twoFactor } from 'better-auth/plugins';
import { sanitizePostAuthRedirect } from './redirect';

type TwoFactorPlugin = ReturnType<typeof twoFactor>;
type SignInHookContext = Parameters<TwoFactorPlugin['hooks']['after'][number]['matcher']>[0];

export const OAUTH_CALLBACK_PATH = '/callback/:id';
export const ID_TOKEN_SIGN_IN_PATH = '/sign-in/social';
export const PASSKEY_SIGN_IN_PATH = '/passkey/verify-authentication';
export const TWO_FACTOR_VERIFY_PAGE = '/login/verify-mfa';

// Authenticator data is a 32-byte RP ID hash followed by a flags byte; bit 2 is User Verified.
const AUTHENTICATOR_FLAGS_OFFSET = 32;
const USER_VERIFIED_FLAG = 0x04;

/** Whether a passkey assertion carries the User Verified flag (PIN or biometric on the device). */
export function isUserVerifiedPasskeyAssertion(body: unknown): boolean {
  const authenticatorData = (body as { response?: { response?: { authenticatorData?: unknown } } })
    ?.response?.response?.authenticatorData;
  if (typeof authenticatorData !== 'string') return false;
  const bytes = Buffer.from(authenticatorData, 'base64url');
  const flags = bytes[AUTHENTICATOR_FLAGS_OFFSET];
  return flags !== undefined && (flags & USER_VERIFIED_FLAG) !== 0;
}

// The plugin's own challenge only matches email, username and phone sign-in.
function signInSkipsTwoFactor(ctx: SignInHookContext): boolean {
  if (ctx.path === OAUTH_CALLBACK_PATH || ctx.path === ID_TOKEN_SIGN_IN_PATH) return true;
  return ctx.path === PASSKEY_SIGN_IN_PATH && !isUserVerifiedPasskeyAssertion(ctx.body);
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
