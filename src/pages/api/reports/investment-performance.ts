import type { APIRoute } from 'astro';
import { getWorkspaceUser, routeErrorResponse, successResponse } from '@/lib/api-utils';
import { limitInvestmentPerformance } from '@/lib/permissions/account-rows';
import { accountCashflowService } from '@/services';

/** GET /api/reports/investment-performance: cost basis, unrealized gain and XIRR per account and class. */
export const GET: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const performance = await accountCashflowService.getPerformance(auth.workspaceId);
    return successResponse(
      limitInvestmentPerformance(performance, context.locals.appPassword?.permissions)
    );
  } catch (error) {
    return routeErrorResponse(error, 'build investment performance');
  }
};
