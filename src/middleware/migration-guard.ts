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
import { APP_LOCK_API, APP_LOCK_PAGE } from '@/lib/app-lock/protocol';
import { MigrationService } from '@/services/migration.service';
import { maintenancePage } from '@/lib/ui/system-response';

/**
 * Paths that can remain reachable during a pending migration.
 * Route guards enforce Upgrade permissions for other roles.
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
  const superAdmin = context.locals.user?.role === 'super_admin';
  const adminUpgrade = superAdmin && pathname === '/upgrade';

  if (!adminUpgrade && isPasslisted(pathname)) {
    return next();
  }

  const pending = await MigrationService.isMigrationPending();

  if (!pending) {
    return adminUpgrade ? context.redirect('/admin', 302) : next();
  }

  // Only super_admin users can access the upgrade page to run migrations.
  if (superAdmin) {
    if (adminUpgrade || pathname === APP_LOCK_PAGE || pathname === APP_LOCK_API) return next();
    return context.redirect('/upgrade', 302);
  }

  // Everyone else sees the maintenance page.
  return maintenancePage();
};
