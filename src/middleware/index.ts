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
import { emitEvent, runInRequestScope, startEventStream } from '@/lib/events';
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
import { offlineCopy } from './offline-copy';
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
  offlineCopy,
  hiddenDecimals,
  routeGuard
);

let serving = false;

function reportStart(): void {
  if (serving) return;
  serving = true;
  if (!startEventStream()) return;
  emitEvent('app.lifecycle', {
    actor: 'system',
    phase: 'start',
    outcome: 'success',
    durationMs: performance.now(),
  });
}

export const onRequest: MiddlewareHandler = (context, next) => {
  if (context.isPrerendered) return next();
  reportStart();
  if (context.url.pathname === READY_PATH) return next();
  return runInRequestScope(context, async () => (await appMiddleware(context, next)) as Response);
};
