import type { APIRoute } from 'astro';
import {
  errorResponse,
  getWorkspaceUser,
  routeErrorResponse,
  successResponse,
} from '@/lib/api-utils';
import { scheduleService } from '@/services';

/** DELETE /api/accounts/:id/schedule/rate-steps/:stepId */
export const DELETE: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const { id, stepId } = context.params;
    if (!id || !stepId || !(await scheduleService.deleteRateStep(auth.workspaceId, id, stepId))) {
      return errorResponse('Rate step not found', 404, 'NOT_FOUND');
    }
    return successResponse({ id: stepId });
  } catch (error) {
    return routeErrorResponse(error, 'delete rate step');
  }
};
