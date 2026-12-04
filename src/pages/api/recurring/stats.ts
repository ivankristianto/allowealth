import type { APIRoute } from 'astro';
import { recurringOccurrenceService, RecurringServiceError, ServiceError } from '@/services';
import { successResponse, errorResponse, getWorkspaceUser } from '@/lib/api-utils';

export const GET: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const stats = await recurringOccurrenceService.getStats(auth.workspaceId);
    return successResponse(stats);
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return errorResponse('Unauthorized', 401);
    }

    if (error instanceof RecurringServiceError || error instanceof ServiceError) {
      return errorResponse(error.message, error.statusCode, error.code);
    }

    return errorResponse('Failed to fetch recurring stats', 500);
  }
};
