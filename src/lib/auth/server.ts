import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import type { BetterAuthOptions } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { captcha, twoFactor } from 'better-auth/plugins';
import { oauthProvider } from '@better-auth/oauth-provider';
import { passkey } from '@better-auth/passkey';
import { eq } from 'drizzle-orm';
import { db } from '@/db';
import * as schema from '@/db/schema/sqlite';
import { INTERNAL_IP_HEADER } from '@/lib/auth/client-ip';
import { isDemoMode } from '@/lib/demo-mode';
import { getEnv } from '@/lib/env';
import { createLogger } from '@/lib/logger';
import { EmailService } from '@/services/email';
import { beforeAuthUserCreate, bootstrapAuthUser } from '@/services/auth.service';
import { securityActivityService } from '@/services/security-activity.service';
import { getAuthBaseURL, getDevelopmentBaseURL } from './base-url';
import { getOAuthProviderOptions } from './oauth-provider-options';
import {
  createMfaPolicy,
  getMfaGeneration,
  MFA_SIGNUP_MESSAGE,
  MFA_SIGNUP_PAUSED,
  mfaCookiePrefix,
} from './mfa-policy';
import { hashPasswordOfAnyLength, verifyPassword } from './password';
import { withOwnerScopedRename } from './passkey-rename';
import { createAuthRequestGuard, type AuthAccountState } from './request-guard';
import { createAuthSecondaryStorage } from './secondary-storage';
import {
  challengeTwoFactorOnEverySignIn,
  logCompletedSignIn,
  passkeyAuthenticationOptions,
  refuseTrustedDevices,
  twoFactorCallbackRedirect,
} from './two-factor-sign-in';

export const AUTH_PATH_PREFIX = '/api/auth';

export function getSessionCookieName(): string {
  const baseURL = getAuthBaseURL();
  const useSecureCookies = baseURL.startsWith('https://');
  return `${useSecureCookies ? '__Secure-' : ''}${mfaCookiePrefix()}.session_token`;
}

const logger = createLogger('better-auth');

export const AUTH_RATE_LIMIT_RULES = {
  '/sign-in/email': { window: 15 * 60, max: 10 },
  '/sign-up/email': { window: 60 * 60, max: 5 },
  '/request-password-reset': { window: 60 * 60, max: 3 },
  '/sign-in/social': { window: 15 * 60, max: 10 },
} as const;

export { getAuthBaseURL };

const RELAXED_NODE_ENVS: ReadonlySet<string> = new Set(['development', 'test']);

/** Rate limits, real OAuth credentials and Turnstile stay on unless NODE_ENV opts out. */
export function authProtectionsEnabled(): boolean {
  return !RELAXED_NODE_ENVS.has(getEnv('NODE_ENV') ?? '');
}

export function getTrustedOrigins(): string[] {
  const trustedOrigins = [getAuthBaseURL()];

  if (!authProtectionsEnabled() && getEnv('DEV_HOST')) {
    trustedOrigins.push(getDevelopmentBaseURL());
  }

  // Allow MCP subdomain routing. PUBLIC_URL must be the apex domain
  // (e.g. https://allowealth.com), not a subdomain, so that
  // https://*.allowealth.com covers mcp.allowealth.com et al.
  const publicUrl = getEnv('PUBLIC_URL');
  if (publicUrl) {
    const url = new URL(publicUrl);
    trustedOrigins.push(`https://*.${url.hostname}`);
  }

  return Array.from(new Set(trustedOrigins));
}

function getGoogleClientId(): string | undefined {
  return (
    getEnv('GOOGLE_CLIENT_ID') ?? (authProtectionsEnabled() ? undefined : 'test-google-client-id')
  );
}

function getGoogleClientSecret(): string | undefined {
  return (
    getEnv('GOOGLE_CLIENT_SECRET') ??
    (authProtectionsEnabled() ? undefined : 'test-google-client-secret')
  );
}

async function loadAccountState(userId: string): Promise<AuthAccountState | null> {
  const [row] = await db
    .select({
      role: schema.users.role,
      deletedAt: schema.users.deleted_at,
      workspaceId: schema.users.workspace_id,
      workspaceStatus: schema.workspaces.status,
    })
    .from(schema.users)
    .leftJoin(schema.workspaces, eq(schema.workspaces.id, schema.users.workspace_id))
    .where(eq(schema.users.id, userId))
    .limit(1);

  if (!row) return null;
  return {
    role: row.role,
    deletedAt: row.deletedAt,
    workspaceInactive: row.workspaceId != null && row.workspaceStatus !== 'active',
  };
}

function createAuthInstance() {
  const protectionsEnabled = authProtectionsEnabled();
  const generation = getMfaGeneration();
  const twoFactorPlugin = challengeTwoFactorOnEverySignIn(twoFactor());
  const mfaPolicy = generation
    ? createMfaPolicy(generation, twoFactorPlugin.endpoints.verifyTOTP)
    : undefined;

  const secret = getEnv('BETTER_AUTH_SECRET');
  if (!secret) {
    throw new Error('BETTER_AUTH_SECRET must be set');
  }

  const googleClientId = getGoogleClientId();
  const googleClientSecret = getGoogleClientSecret();

  if (protectionsEnabled && (!googleClientId || !googleClientSecret)) {
    throw new Error(
      'GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set outside development and test'
    );
  }

  const emailService = new EmailService();
  const turnstileSiteKey = getEnv('PUBLIC_TURNSTILE_SITE_KEY');
  const turnstileSecretKey = getEnv('TURNSTILE_SECRET_KEY');
  const authSecondaryStorage = createAuthSecondaryStorage();

  if (protectionsEnabled && (!turnstileSiteKey || !turnstileSecretKey)) {
    throw new Error(
      'PUBLIC_TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY must be set outside development and test'
    );
  }

  const authPlugins: Array<
    | ReturnType<typeof twoFactor>
    | ReturnType<typeof captcha>
    | ReturnType<typeof withOwnerScopedRename>
    | ReturnType<typeof oauthProvider>
    | ReturnType<typeof refuseTrustedDevices>
    | ReturnType<typeof twoFactorCallbackRedirect>
    | ReturnType<typeof logCompletedSignIn>
    | ReturnType<typeof createMfaPolicy>['plugin']
  > = [
    twoFactorPlugin,
    refuseTrustedDevices(),
    twoFactorCallbackRedirect(),
    logCompletedSignIn((userId) => securityActivityService.logEvent({ type: 'login', userId })),
    withOwnerScopedRename(
      passkey({
        rpID: getEnv('RP_ID') ?? new URL(getAuthBaseURL()).hostname,
        rpName: getEnv('RP_NAME') ?? 'Allowealth',
        origin: getAuthBaseURL(),
        authentication: passkeyAuthenticationOptions,
      }),
      ({ userId, passkeyId, oldName, newName }) =>
        securityActivityService.logEvent({
          type: 'passkey_renamed',
          userId,
          entityId: passkeyId,
          oldValue: { name: oldName },
          newValue: { name: newName },
        })
    ),
    oauthProvider(getOAuthProviderOptions()),
  ];
  if (mfaPolicy) authPlugins.unshift(mfaPolicy.plugin);
  if (turnstileSiteKey && turnstileSecretKey) {
    authPlugins.unshift(
      captcha({
        provider: 'cloudflare-turnstile',
        secretKey: turnstileSecretKey,
      })
    );
  }

  const options: BetterAuthOptions = {
    baseURL: getAuthBaseURL(),
    basePath: AUTH_PATH_PREFIX,
    trustedOrigins: getTrustedOrigins(),
    secret,
    database: drizzleAdapter(db, {
      provider: 'sqlite',
      schema,
    }),
    account: {
      accountLinking: {
        disableImplicitLinking: true,
      },
      encryptOAuthTokens: true,
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user, context) => {
            if (mfaPolicy) {
              throw new APIError('FORBIDDEN', {
                code: MFA_SIGNUP_PAUSED,
                message: MFA_SIGNUP_MESSAGE,
              });
            }
            await beforeAuthUserCreate(user, context);
          },
          after: async (user, context) => {
            await bootstrapAuthUser(user, context);
          },
        },
      },
      account: {
        create: { before: async () => ({ data: { idToken: null } }) },
        update: { before: async () => ({ data: { idToken: null } }) },
      },
      session: {
        ...(mfaPolicy ? { create: { before: mfaPolicy.beforeSessionCreate } } : {}),
        delete: {
          after: async (session, context) => {
            if (context?.path === '/sign-out') {
              await securityActivityService.logEvent({ type: 'logout', userId: session.userId });
            }
          },
        },
      },
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      revokeSessionsOnPasswordReset: true,
      password: {
        hash: hashPasswordOfAnyLength,
        verify: ({ password, hash }) => verifyPassword(password, hash),
      },
      sendResetPassword: async ({ user, url }) => {
        if (!user.email) {
          return;
        }

        try {
          await emailService.sendPasswordReset({
            to: user.email,
            resetUrl: url,
            expiresIn: '1 hour',
          });
        } catch (error) {
          logger.error('password reset delivery unavailable', {
            code: error instanceof Error && 'code' in error ? String(error.code) : 'unknown',
          });
        }
      },
    },
    onAPIError: { errorURL: '/login' },
    socialProviders: {
      google: {
        clientId: googleClientId!,
        clientSecret: googleClientSecret!,
      },
    },
    secondaryStorage: authSecondaryStorage,
    // The OAuth provider binds tokens to session rows and refuses to start
    // with secondary storage unless sessions are also persisted to SQLite.
    ...(authSecondaryStorage ? { session: { storeSessionInDatabase: true } } : {}),
    rateLimit: {
      enabled: protectionsEnabled,
      storage: authSecondaryStorage ? 'secondary-storage' : 'memory',
      customRules: AUTH_RATE_LIMIT_RULES,
    },
    hooks: {
      before: createAuthRequestGuard({ isDemoMode, loadAccountState }),
    },
    advanced: {
      cookiePrefix: mfaCookiePrefix(generation),
      // Only the server-set header: any client-sendable header would let an
      // attacker choose a fresh rate-limit bucket per request.
      ipAddress: {
        ipAddressHeaders: [INTERNAL_IP_HEADER],
      },
    },
    plugins: authPlugins,
  };

  return betterAuth(options);
}

// Lazily initialized auth instance so environment variables are resolved at
// request time rather than at module load.
let authInstance: ReturnType<typeof betterAuth> | null = null;

export const auth = new Proxy({} as ReturnType<typeof betterAuth>, {
  get(_target, prop) {
    if (!authInstance) {
      authInstance = createAuthInstance();
    }
    return authInstance[prop as keyof typeof authInstance];
  },
});

// For testing: reset the lazy instance
export function resetAuthInstance(): void {
  authInstance = null;
}
