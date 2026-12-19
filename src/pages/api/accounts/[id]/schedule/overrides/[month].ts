import type { APIRoute } from 'astro';
import {
  errorResponse,
  getWorkspaceUser,
  isValidationError,
  routeErrorResponse,
  successResponse,
  validateBody,
} from '@/lib/api-utils';
import { setOverrideSchema } from '@/lib/contracts/schedule';
import { scheduleService } from '@/services';

/** PUT /api/accounts/:id/schedule/overrides/:month: hand-edit one month (YYYY-MM). */
export const PUT: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const { id, month } = context.params;
    if (!id || !month) return errorResponse('Account ID and month are required', 400);
    const body = await validateBody(context.request, setOverrideSchema);
    if (isValidationError(body)) {
      return errorResponse('Validation failed', 400, 'VALIDATION_ERROR', body.error.issues);
    }
    return successResponse(
      await scheduleService.setOverride(auth.workspaceId, auth.userId, id, month, body.data)
    );
  } catch (error) {
    return routeErrorResponse(error, 'save schedule override');
  }
};

/** DELETE /api/accounts/:id/schedule/overrides/:month: back to the computed amount. */
export const DELETE: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const { id, month } = context.params;
    if (!id || !month || !(await scheduleService.clearOverride(auth.workspaceId, id, month))) {
      return errorResponse('Override not found', 404, 'NOT_FOUND');
    }
    return successResponse({ account_id: id, month });
  } catch (error) {
    return routeErrorResponse(error, 'delete schedule override');
  }
};
