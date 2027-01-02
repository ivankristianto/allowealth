import type { APIRoute } from 'astro';
import {
  errorResponse,
  getWorkspaceUser,
  isValidationError,
  routeErrorResponse,
  successResponse,
  validateQuery,
} from '@/lib/api-utils';
import { fireProjectionRequestSchema } from '@/lib/contracts/fire-analytics';
import { analyticsService } from '@/services';

/** GET /api/reports/fire/projection: the simulator's projection for a range and its controls. */
export const GET: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const query = validateQuery(context.url, fireProjectionRequestSchema);
    if (isValidationError(query)) {
      return errorResponse('Validation failed', 400, 'VALIDATION_ERROR', query.error.issues);
    }
    return successResponse(await analyticsService.getFireProjection(auth.workspaceId, query.data));
  } catch (error) {
    return routeErrorResponse(error, 'build the FIRE projection');
  }
};
