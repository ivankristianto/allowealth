import type { MiddlewareHandler } from 'astro';
import { db } from '@/db';
import { withHiddenDecimals } from '@/lib/formatting/hidden-decimals-context';
import { WorkspaceMetaService } from '@/services/workspace-meta.service';

const workspaceMeta = new WorkspaceMetaService(db);

export const hiddenDecimals: MiddlewareHandler = async (context, next) => {
  const workspaceId = context.locals.user?.workspaceId;
  if (context.isPrerendered || context.locals.appPassword || !workspaceId) return next();

  const currencies = await workspaceMeta.getHiddenDecimals(workspaceId);
  if (currencies.length === 0) return next();
  return withHiddenDecimals(currencies, next);
};
