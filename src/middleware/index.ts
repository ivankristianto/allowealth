/**
 * Middleware Composition
 *
 * Chains middleware handlers in sequence. Each handler has a single responsibility.
 * Order matters: earlier middleware wraps later ones (onion model).
 *
 * @see https://docs.astro.build/en/guides/middleware/#chaining-middleware
 */

import { sequence } from 'astro:middleware';
import { withWorkspaceTimezones } from '@/lib/workspace-timezone-context';
import { installerGuard } from './installer';
import { perfDebug } from './perf-debug';
import { securityHeaders } from './security-headers';
import { appPasswordAuthentication } from './app-password';
import { authentication } from './auth';
import { csrf } from './csrf';
import { migrationGuard } from './migration-guard';
import { routeGuard } from './route-guard';
import { appLock } from './app-lock';
import { withWorkspaceContext } from '@/lib/workspace-context';

export const onRequest = sequence(
  (_context, next) => withWorkspaceTimezones(next),
  installerGuard,
  perfDebug,
  securityHeaders,
  appPasswordAuthentication,
  authentication,
  csrf,
  appLock,
  migrationGuard,
  (_context, next) => withWorkspaceContext(next),
  routeGuard
);
