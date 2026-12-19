import type { APIRoute } from 'astro';
import { getWorkspaceUser, routeErrorResponse, successResponse } from '@/lib/api-utils';
import { analyticsService } from '@/services';

/** GET /api/reports/net-worth-breakdown: balances by asset class and currency, with stale accounts. */
export const GET: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    return successResponse(await analyticsService.getNetWorthBreakdown(auth.workspaceId));
  } catch (error) {
    return routeErrorResponse(error, 'build the net worth breakdown');
  }
};
