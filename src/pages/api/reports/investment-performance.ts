import type { APIRoute } from 'astro';
import { getWorkspaceUser, routeErrorResponse, successResponse } from '@/lib/api-utils';
import { accountCashflowService } from '@/services';

/** GET /api/reports/investment-performance: cost basis, unrealized gain and XIRR per account and class. */
export const GET: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    return successResponse(await accountCashflowService.getPerformance(auth.workspaceId));
  } catch (error) {
    return routeErrorResponse(error, 'build investment performance');
  }
};
