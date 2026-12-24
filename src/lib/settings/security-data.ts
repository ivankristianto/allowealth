/** Server loaders for the sign-in, apps and activity settings sections, keyed on the user id. */

import { listActiveUserSessions } from '@/lib/auth/active-sessions';
import { auth } from '@/lib/auth/server';
import { isTwoFactorEnabled } from '@/lib/auth/two-factor-status';
import type { NormalizedSession } from '@/lib/auth/types';
import { getMcpOAuthClientName, type ConnectedApp } from '@/lib/mcp-oauth';
import { parseStoredScopes, permissionLabelsFromScopes } from '@/lib/mcp-oauth-scopes';
import type { LimitCategory } from '@/lib/app-password-limits';
import { logError } from '@/lib/utils';
import { db, getActiveSchema } from '@/db';
import { account as authAccount, twoFactor, passkey as passkeyTable } from '@/db/schema/sqlite';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { SessionManagementService } from '@/services/session-management.service';
import { auditLogService, categoryService, workspaceMetaService } from '@/services';
import { UNNAMED_TOKEN_LABEL, type ActivityScope } from '@/services/audit-log.service';
import type { ActivityCursor, ActivityFilter } from '@/lib/security-activity/filters';
import { getCurrentDateISO } from '@/lib/utils/date';
import {
  mcpAppPasswordService,
  type AppPasswordSummary,
} from '@/services/mcp-app-password.service';

export interface ConnectedAccount {
  id: string;
  provider: string;
  email?: string;
  accountId?: string;
  connected: boolean;
  canUnlink: boolean;
}

export interface MfaStatus {
  enabled: boolean;
  hasBackupCodes: boolean;
  backupCodesRemaining: number;
}

export interface PasskeySummary {
  id: string;
  name: string | null;
  createdAt: Date;
}

interface SecurityUser {
  id: string;
  email: string;
  workspaceId?: string | null;
}

export async function loadConnectedApps(userId: string): Promise<ConnectedApp[]> {
  const schema = getActiveSchema();
  const tokens = await db
    .select({
      id: schema.oauthAccessToken.id,
      clientId: schema.oauthAccessToken.clientId,
      createdAt: schema.oauthAccessToken.createdAt,
      expiresAt: schema.oauthAccessToken.expiresAt,
      scopes: schema.oauthAccessToken.scopes,
    })
    .from(schema.oauthAccessToken)
    .where(
      and(
        eq(schema.oauthAccessToken.userId, userId),
        isNull(schema.oauthAccessToken.revoked),
        gt(schema.oauthAccessToken.expiresAt, new Date())
      )
    );

  return tokens.flatMap((token) =>
    token.expiresAt
      ? [
          {
            tokenId: token.id,
            clientName: getMcpOAuthClientName(token.clientId),
            clientId: token.clientId,
            createdAt: token.createdAt,
            accessTokenExpiresAt: token.expiresAt,
            permissionLabels: permissionLabelsFromScopes(parseStoredScopes(token.scopes)),
          },
        ]
      : []
  );
}

type ViewBackupCodes = (input: { body: { userId: string } }) => Promise<{ backupCodes: string[] }>;

// The plugin stores backup codes encrypted, so only its own API can read them. The auth
// instance is typed from BetterAuthOptions, which drops plugin endpoints, hence the cast.
async function getBackupCodeCount(userId: string): Promise<number> {
  const { viewBackupCodes } = auth.api as unknown as { viewBackupCodes: ViewBackupCodes };
  try {
    const { backupCodes } = await viewBackupCodes({ body: { userId } });
    return backupCodes.length;
  } catch (err) {
    // A row the plugin cannot decrypt should cost the count, not the whole security page.
    logError('Failed to read backup codes', err);
    return 0;
  }
}

/** Google link state and two-factor status for the signed-in user. */
export async function loadSignInMethods(
  user: SecurityUser,
  headers: Headers
): Promise<{ connectedAccounts: ConnectedAccount[]; mfaStatus: MfaStatus }> {
  const [authAccounts, authSession, twoFactorState] = await Promise.all([
    db.query.account.findMany({
      where: eq(authAccount.userId, user.id),
    }),
    auth.api.getSession({ headers }).catch(() => null),
    db.query.twoFactor.findFirst({
      where: eq(twoFactor.userId, user.id),
    }),
  ]);

  const googleAccount = authAccounts.find((authProvider) => authProvider.providerId === 'google');
  const canUnlinkGoogleAccount = Boolean(googleAccount) && authAccounts.length > 1;

  const connectedAccounts: ConnectedAccount[] = [
    {
      id: 'google',
      provider: 'Google',
      email: user.email,
      // Better Auth 1.7 account selectors take the local `account.id`, not the provider's ID.
      accountId: googleAccount?.id,
      connected: !!googleAccount,
      canUnlink: canUnlinkGoogleAccount,
    },
  ];

  const enabled = isTwoFactorEnabled(authSession?.user);
  const backupCodesRemaining = enabled && twoFactorState ? await getBackupCodeCount(user.id) : 0;

  return {
    connectedAccounts,
    mfaStatus: { enabled, backupCodesRemaining, hasBackupCodes: backupCodesRemaining > 0 },
  };
}

export async function loadAppPasswords(
  user: SecurityUser
): Promise<{ appPasswords: AppPasswordSummary[]; limitCategories: LimitCategory[] }> {
  try {
    const appPasswords = await mcpAppPasswordService.listForUser(user.id);
    const limitCategories = user.workspaceId ? await categoryService.findAll(user.workspaceId) : [];
    return { appPasswords, limitCategories };
  } catch (err) {
    logError('Failed to fetch app passwords', err);
    return { appPasswords: [], limitCategories: [] };
  }
}

export async function loadSessions(
  userId: string,
  currentToken: string
): Promise<NormalizedSession[] | null> {
  try {
    return SessionManagementService.listForUser(await listActiveUserSessions(userId), currentToken);
  } catch (err) {
    logError('Failed to list sessions', err);
    return null;
  }
}

export async function loadPasskeys(userId: string): Promise<PasskeySummary[] | null> {
  try {
    return await db.query.passkey.findMany({
      where: eq(passkeyTable.userId, userId),
      columns: { id: true, name: true, createdAt: true },
    });
  } catch (err) {
    logError('Failed to fetch passkeys', err);
    return null;
  }
}

export interface SecurityActivityRequest {
  filter: ActivityFilter;
  tokenId: string | null;
  before: ActivityCursor | null;
}

export async function loadSecurityActivity(
  user: SecurityUser & { workspaceId: string },
  request: SecurityActivityRequest
) {
  const timeZone = await workspaceMetaService.getTimezone(user.workspaceId);
  const scope = { userId: user.id, workspaceId: user.workspaceId, timeZone };
  const [page, overview, tokenName] = await Promise.all([
    auditLogService.listActivity(scope, request).catch((err: unknown) => {
      logError('Failed to fetch security activity', err);
      return null;
    }),
    request.tokenId ? null : loadActivityOverview(scope),
    request.tokenId ? loadTokenName(user, request.tokenId) : null,
  ]);
  return { page, overview, tokenName, today: getCurrentDateISO(timeZone) };
}

async function loadActivityOverview(scope: ActivityScope) {
  try {
    const [changes, blocked] = await Promise.all([
      auditLogService.dailyChanges(scope),
      auditLogService.recentlyBlocked(scope),
    ]);
    return { changes, blocked };
  } catch (err) {
    logError('Failed to load the activity overview', err);
    return null;
  }
}

export type ActivityOverview = NonNullable<Awaited<ReturnType<typeof loadActivityOverview>>>;

async function loadTokenName(
  user: SecurityUser & { workspaceId: string },
  tokenId: string
): Promise<string> {
  try {
    const [{ appPasswords }, connectedApps] = await Promise.all([
      loadAppPasswords(user),
      loadConnectedApps(user.id),
    ]);
    const liveTokens = [
      ...appPasswords,
      ...connectedApps.map((app) => ({ id: app.tokenId, name: app.clientName })),
    ];
    return await auditLogService.tokenActivityName(user.id, user.workspaceId, tokenId, liveTokens);
  } catch (err) {
    logError('Failed to name the token activity filter', err);
    return UNNAMED_TOKEN_LABEL;
  }
}
