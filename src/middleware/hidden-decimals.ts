import type { MiddlewareHandler } from 'astro';
import { db } from '@/db';
import type { Currency } from '@/lib/constants/currency';
import { withHiddenDecimals } from '@/lib/formatting/hidden-decimals-context';
import { WorkspaceMetaService } from '@/services/workspace-meta.service';

type ReadHiddenDecimals = (workspaceId: string) => Promise<readonly Currency[]>;

export function createHiddenDecimals(read: ReadHiddenDecimals): MiddlewareHandler {
  return async (context, next) => {
    const workspaceId = context.locals.user?.workspaceId;
    if (context.isPrerendered || context.locals.appPassword || !workspaceId) return next();

    const currencies = await read(workspaceId);
    if (currencies.length === 0) return next();
    return withHiddenDecimals(currencies, next);
  };
}

const workspaceMeta = new WorkspaceMetaService(db);

export const hiddenDecimals = createHiddenDecimals((workspaceId) =>
  workspaceMeta.getHiddenDecimals(workspaceId)
);
