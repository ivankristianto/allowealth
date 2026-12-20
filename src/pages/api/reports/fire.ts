import type { APIRoute } from 'astro';
import {
  errorResponse,
  getWorkspaceUser,
  isValidationError,
  routeErrorResponse,
  successResponse,
  validateQuery,
} from '@/lib/api-utils';
import { fireSummaryRequestSchema } from '@/lib/contracts/fire-analytics';
import { analyticsService } from '@/services';

/** GET /api/reports/fire?start_date&end_date: the FIRE summary; both dates or neither. */
export const GET: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const query = validateQuery(context.url, fireSummaryRequestSchema);
    if (isValidationError(query)) {
      return errorResponse('Validation failed', 400, 'VALIDATION_ERROR', query.error.issues);
    }
    return successResponse(await analyticsService.getFireSummary(auth.workspaceId, query.data));
  } catch (error) {
    return routeErrorResponse(error, 'build the FIRE summary');
  }
};
