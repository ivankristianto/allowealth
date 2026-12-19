import type { APIRoute } from 'astro';
import {
  errorResponse,
  getWorkspaceUser,
  isValidationError,
  routeErrorResponse,
  successResponse,
  validateBody,
} from '@/lib/api-utils';
import { updateScheduleSettingsSchema } from '@/lib/contracts/schedule';
import { scheduleService } from '@/services';

/** GET /api/schedule/settings: the assumed future rate and the capital gain categories. */
export const GET: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    return successResponse(await scheduleService.getSettings(auth.workspaceId));
  } catch (error) {
    return routeErrorResponse(error, 'fetch schedule settings');
  }
};

/** PUT /api/schedule/settings: partial update; a field left out keeps its value. */
export const PUT: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const body = await validateBody(context.request, updateScheduleSettingsSchema);
    if (isValidationError(body)) {
      return errorResponse('Validation failed', 400, 'VALIDATION_ERROR', body.error.issues);
    }
    return successResponse(await scheduleService.updateSettings(auth.workspaceId, body.data));
  } catch (error) {
    return routeErrorResponse(error, 'update schedule settings');
  }
};
