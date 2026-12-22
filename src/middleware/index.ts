/**
 * Middleware Composition
 *
 * Chains middleware handlers in sequence. Each handler has a single responsibility.
 * Order matters: earlier middleware wraps later ones (onion model).
 *
 * @see https://docs.astro.build/en/guides/middleware/#chaining-middleware
 */

import type { MiddlewareHandler } from 'astro';
import { sequence } from 'astro/middleware';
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
import { hiddenDecimals } from './hidden-decimals';
import { withWorkspaceContext } from '@/lib/workspace-context';

const READY_PATH = '/api/ready';

const appMiddleware = sequence(
  (_context, next) => withWorkspaceTimezones(next),
  installerGuard,
  perfDebug,
  securityHeaders,
  appPasswordAuthentication,
  authentication,
  csrf,
  // Resolve the pending-upgrade redirect before App Lock chooses an unlock destination.
  migrationGuard,
  appLock,
  (_context, next) => withWorkspaceContext(next),
  hiddenDecimals,
  routeGuard
);

export const onRequest: MiddlewareHandler = (context, next) =>
  context.url.pathname === READY_PATH ? next() : appMiddleware(context, next);
