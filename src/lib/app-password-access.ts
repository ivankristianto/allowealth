/**
 * How app password access is offered and shown: the presets, the custom picker's groups and
 * the labels the token list uses. No DB imports, so components and client scripts can share it.
 */

import type { AppPasswordLimits } from '@/lib/app-password-limits';
import { APP_PASSWORD_SCOPES, type AppPasswordScope } from '@/lib/mcp-app-password';
import type { TokenRateLimit } from '@/lib/token-rate-limit';
import {
  PERMISSIONS,
  expandPermissionGrants,
  type Permission,
  type PermissionGrant,
  type PermissionResource,
} from '@/lib/permissions/registry';
import type { AppPasswordSummary } from '@/services/mcp-app-password.service';

interface AppPasswordPresetDefinition {
  label: string;
  description: string;
  /** Wildcards, so a preset keeps covering permissions added later. */
  grants: readonly PermissionGrant[];
}

export const APP_PASSWORD_PRESETS: Readonly<Record<AppPasswordScope, AppPasswordPresetDefinition>> =
  {
    read: {
      label: 'Read only',
      description:
        'Reads accounts, categories, transactions, budgets, the dashboard, analytics and exchange rates. Over REST also scheduled items, reports and sinking funds.',
      grants: ['*:read'],
    },
    'read-write': {
      label: 'Read and write',
      description:
        'Also adds expenses and income. Over REST also edits and deletes transactions, adds scheduled items and marks bills paid.',
      grants: ['*'],
    },
  };

export type AppPasswordPreset = AppPasswordScope | 'custom';

/** Only the exact stored wildcard is a preset; an explicit list, even of everything, is custom. */
export function deriveAppPasswordPreset(grants: readonly PermissionGrant[]): AppPasswordPreset {
  const preset = APP_PASSWORD_SCOPES.find((scope) => {
    const presetGrants = APP_PASSWORD_PRESETS[scope].grants;
    return (
      grants.length === presetGrants.length &&
      presetGrants.every((grant, index) => grants[index] === grant)
    );
  });
  return preset ?? 'custom';
}

/** What a token learns about itself, from REST `GET /api/app-password/self` and MCP `get_token_info`. */
export interface AppPasswordTokenInfo {
  kind: 'app_password';
  id: string;
  name: string;
  preset: AppPasswordPreset;
  permissions: readonly Permission[];
  /** Write limits; `{}` when the token has none. */
  limits: AppPasswordLimits;
  expires_at: string | null;
  created_at: string;
  /** Null where no limit applies, as on the stdio MCP server. */
  rate_limit: TokenRateLimit | null;
}

/** What an OAuth token learns about itself from MCP `get_token_info`. */
export interface OAuthTokenInfo {
  kind: 'oauth';
  permissions: readonly Permission[];
}

export type TokenInfo = AppPasswordTokenInfo | OAuthTokenInfo;

/** `permissions` are the expanded grants the request was authorized with. */
export function describeAppPasswordToken(
  token: Pick<AppPasswordSummary, 'id' | 'name' | 'preset' | 'limits' | 'createdAt' | 'expiresAt'>,
  permissions: readonly Permission[],
  rateLimit: TokenRateLimit | null
): AppPasswordTokenInfo {
  return {
    kind: 'app_password',
    id: token.id,
    name: token.name,
    preset: token.preset,
    permissions,
    limits: token.limits,
    expires_at: token.expiresAt?.toISOString() ?? null,
    created_at: token.createdAt.toISOString(),
    rate_limit: rateLimit,
  };
}

export type AppPasswordAccessDescription =
  | { kind: 'preset'; preset: AppPasswordScope; label: string }
  | { kind: 'custom'; permissionLabels: string[] };

/** What the token list shows: the preset's name, or one label per custom permission. */
export function describeAppPasswordAccess(
  grants: readonly PermissionGrant[]
): AppPasswordAccessDescription {
  const preset = deriveAppPasswordPreset(grants);
  if (preset !== 'custom') {
    return { kind: 'preset', preset, label: APP_PASSWORD_PRESETS[preset].label };
  }
  const granted = new Set<string>(expandPermissionGrants(grants));
  const permissionLabels = PERMISSIONS.filter((permission) => granted.has(permission.id)).map(
    (permission) => permission.label
  );
  return {
    kind: 'custom',
    permissionLabels: permissionLabels.length > 0 ? permissionLabels : ['No permissions'],
  };
}

const RESOURCE_GROUPS = [
  { resource: 'transactions', label: 'Transactions' },
  { resource: 'budgets', label: 'Budgets' },
  { resource: 'recurring', label: 'Recurring bills' },
  { resource: 'accounts', label: 'Accounts' },
  { resource: 'categories', label: 'Categories' },
  { resource: 'settings', label: 'Workspace settings' },
  { resource: 'members', label: 'Workspace members' },
  { resource: 'forecast', label: 'Forecast' },
  { resource: 'reports', label: 'Reports' },
  { resource: 'analytics', label: 'Analytics and FIRE' },
  { resource: 'fx', label: 'Exchange rates' },
  { resource: 'funds', label: 'Sinking funds' },
] as const satisfies readonly { resource: PermissionResource; label: string }[];

/** The registry grouped by resource, in registry order, for the custom permission picker. */
export const PERMISSION_GROUPS = RESOURCE_GROUPS.map(({ resource, label }) => ({
  resource,
  label,
  permissions: PERMISSIONS.filter((permission) => permission.id.startsWith(`${resource}:`)),
}));
