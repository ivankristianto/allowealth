/**
 * Which REST routes an app password may call, and with which methods.
 * Deny by default: a route missing here returns 403 for Bearer app passwords.
 */

import type { Permission } from '@/lib/permissions/registry';

export type AppPasswordRestMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** Marks a route that carries no workspace data, such as the OpenAPI document or the token's own description. */
export const ANY_VALID_TOKEN = 'any-valid-token';

export type AppPasswordRestPermission = Permission | typeof ANY_VALID_TOKEN;

export type AppPasswordRestPermissionMap = Readonly<
  Partial<Record<AppPasswordRestMethod, AppPasswordRestPermission>>
>;

export interface AppPasswordRestRoute {
  /** OpenAPI-style template; a `{name}` segment matches one ID segment. */
  path: string;
  methods: readonly AppPasswordRestMethod[];
  permissions: AppPasswordRestPermissionMap;
  /** Further permissions a method needs because its response carries rows another scope guards. */
  also?: AppPasswordRestAlsoMap;
}

export type AppPasswordRestAlsoMap = Readonly<
  Partial<Record<AppPasswordRestMethod, readonly Permission[]>>
>;

// Methods come from the permission map, so an allowed method cannot lack a permission.
function rule(
  path: string,
  permissions: AppPasswordRestPermissionMap,
  also?: AppPasswordRestAlsoMap
): AppPasswordRestRoute {
  return {
    path,
    methods: Object.keys(permissions) as AppPasswordRestMethod[],
    permissions,
    ...(also && { also }),
  };
}

export const APP_PASSWORD_REST_ROUTES: readonly AppPasswordRestRoute[] = [
  rule('/api/openapi.json', { GET: ANY_VALID_TOKEN }),
  rule('/api/app-password/self', { GET: ANY_VALID_TOKEN }),

  rule('/api/transactions', { GET: 'transactions:read', POST: 'transactions:create' }),
  rule('/api/transactions/bulk', { POST: 'transactions:delete' }),
  rule('/api/transactions/{id}', {
    GET: 'transactions:read',
    PUT: 'transactions:update',
    DELETE: 'transactions:delete',
  }),
  rule('/api/transactions/{id}/history', { GET: 'transactions:read' }),

  rule('/api/budget/overview', { GET: 'budgets:read' }),
  rule('/api/budget/history', { GET: 'budgets:read' }),
  rule('/api/budget/category-trends', { GET: 'budgets:read' }),
  rule('/api/budget/category/{id}/remaining', { GET: 'budgets:read' }),
  rule('/api/budgets', { GET: 'budgets:read', POST: 'budgets:write' }),
  rule('/api/budgets/{id}', { GET: 'budgets:read', DELETE: 'budgets:write' }),

  rule('/api/recurring', { GET: 'recurring:read', POST: 'recurring:write' }),
  rule('/api/recurring/overview', { GET: 'recurring:read' }),
  rule('/api/recurring/{id}', { GET: 'recurring:read', PUT: 'recurring:write' }),
  rule('/api/recurring/occurrences', { GET: 'recurring:read' }),
  rule('/api/recurring/occurrences/{id}/confirm', { POST: 'recurring:confirm' }),
  rule('/api/recurring/calendar', { GET: 'recurring:read' }),
  rule('/api/recurring/forecast', { GET: 'recurring:read' }),
  rule('/api/recurring/stats', { GET: 'recurring:read' }),

  rule('/api/accounts', { GET: 'accounts:read', POST: 'accounts:write' }),
  rule('/api/accounts/{id}', { GET: 'accounts:read', PUT: 'accounts:write' }),
  rule('/api/accounts/{id}/balance', { POST: 'accounts:write' }),
  rule('/api/accounts/{id}/history', { GET: 'accounts:read' }),
  rule('/api/accounts/{id}/transfer-owner', { PATCH: 'accounts:write' }),
  rule('/api/accounts/{id}/cashflows', { GET: 'accounts:read', POST: 'accounts:write' }),
  rule('/api/accounts/{id}/cashflows/{cashflowId}', { DELETE: 'accounts:write' }),
  rule('/api/categories', { GET: 'categories:read', POST: 'categories:write' }),
  rule('/api/categories/{id}', {
    GET: 'categories:read',
    PUT: 'categories:write',
    DELETE: 'categories:write',
  }),
  rule('/api/account-categories', { GET: 'categories:read', POST: 'categories:write' }),
  rule('/api/account-categories/{id}', { GET: 'categories:read' }),
  rule('/api/workspace/settings', { GET: 'settings:read' }),
  rule('/api/workspace/members', { GET: 'members:read' }),

  rule('/api/forecast', { GET: 'forecast:read' }),
  rule('/api/reports', { GET: 'reports:read' }),
  rule('/api/reports/expenses', { GET: 'reports:read' }),
  rule('/api/reports/income', { GET: 'reports:read' }),
  rule('/api/reports/members', { GET: 'reports:read' }),
  rule('/api/reports/category-drilldown', { GET: 'reports:read' }),

  rule('/api/reports/fire', { GET: 'analytics:read' }),
  rule('/api/reports/fire/projection', { GET: 'analytics:read' }),
  rule('/api/reports/fire/next-deposit', { GET: 'analytics:read' }),
  rule('/api/reports/monthly-summary', { GET: 'analytics:read' }),
  rule('/api/reports/net-worth-breakdown', { GET: 'analytics:read' }),
  rule('/api/reports/investment-performance', { GET: 'analytics:read' }),
  rule('/api/settings/fire', { GET: 'analytics:read', PUT: 'analytics:write' }),

  rule('/api/exchange-rates', { GET: 'fx:read', POST: 'fx:write' }),
  rule('/api/exchange-rates/{id}', { DELETE: 'fx:write' }),

  rule('/api/sinking-funds', { GET: 'funds:read', POST: 'funds:write' }),
  rule('/api/sinking-funds/{id}', { PUT: 'funds:write', DELETE: 'funds:write' }),
  rule('/api/sinking-funds/safe-to-spend', { GET: 'funds:read' }),

  rule('/api/accounts/{id}/schedule', {
    GET: 'accounts:read',
    PUT: 'accounts:write',
    DELETE: 'accounts:write',
  }),
  rule('/api/accounts/{id}/schedule/overrides/{month}', {
    PUT: 'accounts:write',
    DELETE: 'accounts:write',
  }),
  rule('/api/accounts/{id}/schedule/rate-steps', { POST: 'accounts:write' }),
  rule('/api/accounts/{id}/schedule/rate-steps/{stepId}', { DELETE: 'accounts:write' }),
  // The year grid names every holding, the expense grid every recurring template
  rule('/api/schedule', { GET: 'analytics:read' }, { GET: ['accounts:read'] }),
  rule('/api/schedule/expenses', { GET: 'analytics:read' }, { GET: ['recurring:read'] }),
  rule('/api/schedule/settings', { GET: 'analytics:read', PUT: 'analytics:write' }),
  // Receipts are transactions: listing reads them, a link changes how one is counted
  rule(
    '/api/schedule/receipts',
    { GET: 'accounts:read', POST: 'accounts:write' },
    { GET: ['transactions:read'], POST: ['transactions:update'] }
  ),
  // Open months name holdings, read their receipts and flag income templates; recording one
  // creates the transaction and its link
  rule(
    '/api/schedule/payments',
    { GET: 'accounts:read', POST: 'accounts:write' },
    {
      GET: ['transactions:read', 'recurring:read'],
      POST: ['accounts:read', 'transactions:read', 'transactions:create'],
    }
  ),
  rule(
    '/api/schedule/receipts/{transactionId}',
    { DELETE: 'accounts:write' },
    { DELETE: ['transactions:update'] }
  ),
];

export type AppPasswordRestDecision =
  | { allowed: true }
  | { allowed: false; code: 'APP_PASSWORD_ROUTE_NOT_ALLOWED'; message: string; details?: never }
  | {
      allowed: false;
      code: 'APP_PASSWORD_PERMISSION_MISSING';
      message: string;
      details: { permission: Permission };
    };

const ID_PLACEHOLDER = /^\{\w+\}$/;

// IDs are nanoid-style; anything else (encoded slashes, dots) cannot match a segment.
const ID_SEGMENT = /^[A-Za-z0-9_-]+$/;

/**
 * Exclude these static siblings from ID rules so permission checks follow Astro’s route priority.
 * @see https://docs.astro.build/en/guides/routing/#route-priority-order
 */
const STATIC_SIBLING_SEGMENTS: ReadonlySet<string> = new Set([
  'bulk',
  'export',
  'import',
  'template',
  'closed',
  'transfer',
  'copy',
  'initialize',
  'icon-preview',
  'occurrences',
  'calendar',
  'forecast',
  'stats',
  'safe-to-spend',
]);

const COMPILED_ROUTES = APP_PASSWORD_REST_ROUTES.map((route) => ({
  ...route,
  segments: route.path.split('/'),
}));

function matchesTemplate(templateSegments: readonly string[], pathSegments: string[]): boolean {
  if (templateSegments.length !== pathSegments.length) return false;
  return templateSegments.every((templateSegment, index) => {
    const segment = pathSegments[index];
    if (!ID_PLACEHOLDER.test(templateSegment)) return templateSegment === segment;
    return ID_SEGMENT.test(segment) && !STATIC_SIBLING_SEGMENTS.has(segment);
  });
}

/** The permission `method` needs on `route`, or undefined when the method is not allowed. HEAD needs what GET needs. */
export function requiredPermission(
  route: AppPasswordRestRoute,
  method: string
): AppPasswordRestPermission | undefined {
  const upperMethod = method.toUpperCase();
  const effectiveMethod = upperMethod === 'HEAD' ? 'GET' : upperMethod;
  return Object.hasOwn(route.permissions, effectiveMethod)
    ? route.permissions[effectiveMethod as AppPasswordRestMethod]
    : undefined;
}

/** The further permissions `method` needs on `route`; empty for most routes. */
export function alsoRequiredPermissions(
  route: AppPasswordRestRoute,
  method: string
): readonly Permission[] {
  const upperMethod = method.toUpperCase();
  const effectiveMethod = (upperMethod === 'HEAD' ? 'GET' : upperMethod) as AppPasswordRestMethod;
  return route.also?.[effectiveMethod] ?? [];
}

/** The permission a token holding the expanded `permissions` lacks for `required`, or null. */
export function missingPermission(
  required: AppPasswordRestPermission,
  permissions: readonly Permission[]
): Permission | null {
  return required === ANY_VALID_TOKEN || permissions.includes(required) ? null : required;
}

/** `permissions` are the token's expanded grants. */
export function authorizeAppPasswordRequest(
  method: string,
  pathname: string,
  permissions: readonly Permission[]
): AppPasswordRestDecision {
  const upperMethod = method.toUpperCase();
  const pathSegments = (pathname.length > 1 ? pathname.replace(/\/$/, '') : pathname).split('/');
  const route = COMPILED_ROUTES.find((candidate) =>
    matchesTemplate(candidate.segments, pathSegments)
  );

  const required = route && requiredPermission(route, method);
  if (!required) {
    return {
      allowed: false,
      code: 'APP_PASSWORD_ROUTE_NOT_ALLOWED',
      message: `App passwords cannot use ${upperMethod} ${pathname}`,
    };
  }

  const missing =
    missingPermission(required, permissions) ??
    alsoRequiredPermissions(route, method).find((extra) => !permissions.includes(extra)) ??
    null;
  if (missing === null) {
    return { allowed: true };
  }

  return {
    allowed: false,
    code: 'APP_PASSWORD_PERMISSION_MISSING',
    message: `This app password does not have the ${missing} permission`,
    details: { permission: missing },
  };
}
