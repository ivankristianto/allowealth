import type { APIRoute } from 'astro';
import { getWorkspaceUser, routeErrorResponse, successResponse } from '@/lib/api-utils';
import { limitNetWorthBreakdown } from '@/lib/permissions/account-rows';
import { analyticsService } from '@/services';

/** GET /api/reports/net-worth-breakdown: balances by asset class and currency, with stale accounts. */
export const GET: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const breakdown = await analyticsService.getNetWorthBreakdown(auth.workspaceId);
    // An app password with analytics:read alone gets the totals, not the accounts behind them
    return successResponse(
      limitNetWorthBreakdown(breakdown, context.locals.appPassword?.permissions)
    );
  } catch (error) {
    return routeErrorResponse(error, 'build the net worth breakdown');
  }
};
