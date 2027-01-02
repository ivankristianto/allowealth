import type { APIRoute } from 'astro';
import {
  errorResponse,
  getWorkspaceUser,
  isValidationError,
  routeErrorResponse,
  successResponse,
  validateQuery,
} from '@/lib/api-utils';
import { scheduleYearQuerySchema } from '@/lib/contracts/schedule';
import { scheduleService } from '@/services';

/** GET /api/schedule?year=&owner=: income from scheduled holdings for a calendar year. */
export const GET: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const query = validateQuery(context.url, scheduleYearQuerySchema);
    if (isValidationError(query)) {
      return errorResponse('Validation failed', 400, 'VALIDATION_ERROR', query.error.issues);
    }
    return successResponse(
      await scheduleService.getYear(auth.workspaceId, {
        year: query.data.year === undefined ? undefined : Number(query.data.year),
        ownerId: query.data.owner,
      })
    );
  } catch (error) {
    return routeErrorResponse(error, 'fetch schedule');
  }
};
