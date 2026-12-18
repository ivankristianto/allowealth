/**
 * Migration Guard Middleware
 *
 * Checks whether database migrations are pending on every request.
 * When pending:
 *   - super_admin users -> redirect to /upgrade to trigger the migration
 *   - everyone else -> 503 inline maintenance page (URL preserved)
 *
 * Placed after `csrf` and before `routeGuard` in the middleware chain.
 *
 * Imports MigrationService, which uses the shared db proxy from @/db
 * (bun:sqlite).
 */

import type { MiddlewareHandler } from 'astro';
import { MigrationService } from '@/services/migration.service';
import { maintenancePage } from '@/lib/ui/system-response';

/**
 * Paths that always bypass the migration check.
 * The upgrade page and its API endpoints must pass through so the admin
 * can reach the UI and trigger/poll the migration.
 */
const PASSLIST_EXACT = [
  '/upgrade',
  '/api/admin/upgrade/run',
  '/api/admin/upgrade/status',
  '/login',
  '/favicon.ico',
];

/** Prefix-matched paths (e.g. static asset directories). */
const PASSLIST_PREFIX = ['/_astro/', '/api/auth/'];

function isPasslisted(pathname: string): boolean {
  return (
    PASSLIST_EXACT.includes(pathname) ||
    PASSLIST_PREFIX.some((prefix) => pathname.startsWith(prefix))
  );
}

export const migrationGuard: MiddlewareHandler = async (context, next) => {
  const { pathname } = context.url;

  // Skip the check for upgrade UI, its API endpoints, and static assets
  if (isPasslisted(pathname)) {
    return next();
  }

  const pending = await MigrationService.isMigrationPending();

  if (!pending) {
    return next();
  }

  // Only super_admin users can access the upgrade page to run migrations.
  if (context.locals.user?.role === 'super_admin') {
    return context.redirect('/upgrade', 302);
  }

  // Everyone else sees the maintenance page.
  return maintenancePage();
};
