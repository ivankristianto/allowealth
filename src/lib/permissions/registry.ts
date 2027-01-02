/**
 * Permissions an app password can hold, as `resource:action`. REST allowlist rules and MCP tools
 * name the permission they need. No DB imports, so client scripts can share this module.
 */

export const PERMISSIONS = [
  {
    id: 'transactions:read',
    label: 'Read transactions',
    description: 'List and view transactions and their edit history.',
  },
  {
    id: 'transactions:create',
    label: 'Add transactions',
    description:
      'Record new expenses, income and transfers. A transfer changes both account balances.',
  },
  {
    id: 'transactions:update',
    label: 'Edit transactions',
    description: 'Change existing transactions.',
  },
  {
    id: 'transactions:delete',
    label: 'Delete transactions',
    description: 'Delete transactions.',
  },
  {
    id: 'transactions:attribute',
    label: 'Attribute transactions to members',
    description:
      'Record new transactions as another member of the same workspace (workspace admin only).',
    optIn: true,
  },
  {
    id: 'budgets:read',
    label: 'Read budgets',
    description: 'View budgets, budget history and category spending trends.',
  },
  {
    id: 'budgets:write',
    label: 'Manage budgets',
    description: 'Create and delete monthly budgets.',
    optIn: true,
  },
  {
    id: 'recurring:read',
    label: 'Read recurring bills',
    description: 'View recurring bills, their upcoming occurrences, calendar and stats.',
  },
  {
    id: 'recurring:write',
    label: 'Manage recurring bills',
    description: 'Create and edit recurring bills.',
  },
  {
    id: 'recurring:confirm',
    label: 'Confirm recurring bills',
    description: 'Confirm a due occurrence, which records its transaction.',
  },
  {
    id: 'accounts:read',
    label: 'Read accounts',
    description: 'View accounts, balances, balance history and account totals.',
  },
  {
    id: 'accounts:write',
    label: 'Manage accounts',
    description:
      'Create and edit accounts, record balance snapshots and transfer account ownership.',
    optIn: true,
  },
  {
    id: 'categories:read',
    label: 'Read categories',
    description: 'View budget categories and account categories.',
  },
  {
    id: 'categories:write',
    label: 'Manage categories',
    description: 'Create, rename and delete budget categories and create account categories.',
    optIn: true,
  },
  {
    id: 'settings:read',
    label: 'Read workspace settings',
    description: 'View workspace settings such as currency and timezone.',
  },
  {
    id: 'members:read',
    label: 'Read workspace members',
    description: 'View workspace members, their roles and email addresses.',
    optIn: true,
  },
  {
    id: 'forecast:read',
    label: 'Read forecast',
    description: 'View the cash flow forecast.',
  },
  {
    id: 'reports:read',
    label: 'Read reports',
    description: 'View expense, income, member and category reports.',
  },
  {
    id: 'analytics:read',
    label: 'Read analytics',
    description:
      'View the monthly summary, net worth breakdown, investment performance, FIRE summary and FIRE settings. Rows that name an account also need Read accounts.',
  },
  {
    id: 'analytics:write',
    label: 'Manage FIRE settings',
    description: 'Change the FIRE settings the analytics are computed with.',
    optIn: true,
  },
  {
    id: 'fx:read',
    label: 'Read exchange rates',
    description: 'View stored monthly exchange rates, the latest rate and the 12-month median.',
  },
  {
    id: 'fx:write',
    label: 'Manage exchange rates',
    description: 'Add, replace and delete monthly exchange rates.',
    optIn: true,
  },
  {
    id: 'funds:read',
    label: 'Read sinking funds',
    description: 'View sinking funds and the safe-to-spend figure.',
  },
  {
    id: 'funds:write',
    label: 'Manage sinking funds',
    description: 'Create, edit and delete sinking funds.',
    optIn: true,
  },
] as const satisfies readonly {
  id: `${string}:${string}`;
  label: string;
  description: string;
  /** Opt-in permissions are never auto-granted by `*` or `*:read` wildcards. */
  optIn?: true;
}[];

export type Permission = (typeof PERMISSIONS)[number]['id'];

export type PermissionResource = Permission extends `${infer Resource}:${string}`
  ? Resource
  : never;

/** Stored grants may also be wildcards, expanded against the registry when a token is verified. */
export type PermissionGrant = Permission | '*' | '*:read';

export const PERMISSION_IDS: readonly Permission[] = PERMISSIONS.map((permission) => permission.id);

const PERMISSION_ID_SET: ReadonlySet<string> = new Set(PERMISSION_IDS);

const OPT_IN_PERMISSION_SET: ReadonlySet<string> = new Set(
  PERMISSIONS.filter((permission) => 'optIn' in permission && permission.optIn).map(
    (permission) => permission.id
  )
);

export function isPermission(value: unknown): value is Permission {
  return typeof value === 'string' && PERMISSION_ID_SET.has(value);
}

export function isReadPermission(permission: Permission): boolean {
  return permission.endsWith(':read');
}

export function isOptInPermission(permission: Permission): boolean {
  return OPT_IN_PERMISSION_SET.has(permission);
}

/**
 * Expands stored grants to concrete permissions in registry order. Unknown values are dropped
 * rather than thrown, so a permission removed from the registry denies instead of failing auth.
 * Opt-in permissions are granted only when explicitly listed, never via `*` or `*:read`.
 */
export function expandPermissionGrants(grants: unknown): Permission[] {
  if (!Array.isArray(grants)) return [];
  const granted = new Set<unknown>(grants);
  return PERMISSION_IDS.filter((permission) => {
    if (granted.has(permission)) return true;
    if (isOptInPermission(permission)) return false;
    return granted.has('*') || (granted.has('*:read') && isReadPermission(permission));
  });
}
