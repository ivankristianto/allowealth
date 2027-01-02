import type { APIRoute } from 'astro';
import {
  errorResponse,
  getWorkspaceUser,
  isValidationError,
  routeErrorResponse,
  successResponse,
  validateQuery,
} from '@/lib/api-utils';
import { monthlySummaryRequestSchema } from '@/lib/contracts/fire-analytics';
import { analyticsService } from '@/services';

/** GET /api/reports/monthly-summary?start_date&end_date: income, spend, net burn and savings rate per month. */
export const GET: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const query = validateQuery(context.url, monthlySummaryRequestSchema);
    if (isValidationError(query)) {
      return errorResponse('Validation failed', 400, 'VALIDATION_ERROR', query.error.issues);
    }
    return successResponse(await analyticsService.getMonthlySummary(auth.workspaceId, query.data));
  } catch (error) {
    return routeErrorResponse(error, 'build the monthly summary');
  }
};
