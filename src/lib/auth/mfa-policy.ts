import { getCurrentAdapter, type BetterAuthOptions, type BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { getEnv } from '@/lib/env';
import { createMfaReplacementEndpoints, type TotpVerifier } from './mfa-replacement';
import {
  ID_TOKEN_SIGN_IN_PATH,
  OAUTH_CALLBACK_PATH,
  PASSKEY_SIGN_IN_PATH,
  TWO_FACTOR_COMPLETION_PATHS,
} from './two-factor-sign-in';

export const MFA_ENROLLMENT_REQUIRED = 'MFA_ENROLLMENT_REQUIRED';
export const MFA_ENROLLMENT_MESSAGE =
  'This account needs a verified authenticator before it can sign in. Contact your administrator.';
export const MFA_SIGNUP_PAUSED = 'MFA_SIGNUP_PAUSED';
export const MFA_SIGNUP_MESSAGE =
  'Registration is paused while authenticator enrollment is required.';

export function parseMfaGeneration(value: string | undefined): string | undefined {
  if (!value) return undefined;
  if (!/^[a-z0-9][a-z0-9-]{7,31}$/.test(value)) {
    throw new Error(
      'AUTH_MFA_REQUIRED_GENERATION must be 8–32 lowercase letters, digits or hyphens'
    );
  }
  return value;
}

export function getMfaGeneration(): string | undefined {
  return parseMfaGeneration(getEnv('AUTH_MFA_REQUIRED_GENERATION'));
}

type DatabaseHooks = NonNullable<BetterAuthOptions['databaseHooks']>;
type SessionCreateHooks = NonNullable<NonNullable<DatabaseHooks['session']>['create']>;

const PRIMARY_SIGN_IN_PATHS = new Set([
  '/sign-in/email',
  ID_TOKEN_SIGN_IN_PATH,
  OAUTH_CALLBACK_PATH,
  PASSKEY_SIGN_IN_PATH,
]);

export function mfaCookiePrefix(generation = getMfaGeneration()): string {
  return generation ? `allowealth-mfa-${generation}` : 'allowealth';
}

export function createMfaPolicy(generation: string, verifyTotp: TotpVerifier) {
  const sessionIdPrefix = `mfa-${generation}:`;
  const isPolicySession = (id: string) => id.startsWith(sessionIdPrefix);
  const beforeSessionCreate: NonNullable<SessionCreateHooks['before']> = async (session, ctx) => {
    const path = ctx?.path ?? '';
    const current = ctx?.context.session?.session;
    const passwordRotation =
      path === '/change-password' &&
      current?.userId === session.userId &&
      isPolicySession(current.id);
    if (
      !ctx ||
      (!PRIMARY_SIGN_IN_PATHS.has(path) &&
        !TWO_FACTOR_COMPLETION_PATHS.has(path) &&
        !passwordRotation)
    ) {
      throw new APIError('FORBIDDEN', {
        code: 'MFA_SIGN_IN_REQUIRED',
        message: 'Sign in to continue with your authenticator or backup code.',
      });
    }

    const adapter = await getCurrentAdapter(ctx.context.adapter);
    const [user, authenticator] = await Promise.all([
      adapter.findOne({
        model: 'user',
        where: [
          { field: 'id', value: session.userId },
          { field: 'twoFactorEnabled', value: true },
        ],
        select: ['id'],
      }),
      adapter.findOne({
        model: 'twoFactor',
        where: [
          { field: 'userId', value: session.userId },
          { field: 'verified', value: true },
        ],
        select: ['id'],
      }),
    ]);
    if (!user || !authenticator) {
      throw new APIError('FORBIDDEN', {
        code: MFA_ENROLLMENT_REQUIRED,
        message: MFA_ENROLLMENT_MESSAGE,
      });
    }

    return { data: { id: `${sessionIdPrefix}${crypto.randomUUID()}` } };
  };

  const plugin = {
    id: 'required-interactive-mfa',
    endpoints: createMfaReplacementEndpoints(verifyTotp),
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path !== '/get-session' && ctx.path !== '/sign-out',
          handler: createAuthMiddleware(async (ctx) => {
            if (ctx.path === '/two-factor/disable') {
              throw new APIError('FORBIDDEN', {
                code: 'MFA_DISABLE_FORBIDDEN',
                message: 'An authenticator is required on this deployment.',
              });
            }
            const session = await getSessionFromCtx(ctx, { disableRefresh: true });
            if (session && !isPolicySession(session.session.id)) {
              throw new APIError('UNAUTHORIZED', {
                code: 'MFA_SIGN_IN_REQUIRED',
                message: 'Sign out and sign in again to continue.',
              });
            }
          }),
        },
      ],
      after: [
        {
          matcher: (ctx) => ctx.path === '/get-session',
          handler: createAuthMiddleware(async (ctx) => {
            const result = ctx.context.returned as { session?: { id: string } } | null;
            if (result?.session && !isPolicySession(result.session.id)) return ctx.json(null);
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;

  return { beforeSessionCreate, plugin };
}
