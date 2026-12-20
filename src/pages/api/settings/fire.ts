import type { APIRoute } from 'astro';
import {
  errorResponse,
  getWorkspaceUser,
  isValidationError,
  routeErrorResponse,
  successResponse,
  validateBody,
} from '@/lib/api-utils';
import { updateFireSettingsSchema } from '@/lib/contracts/fire-analytics';
import { fireSettingsService } from '@/services';

/** GET /api/settings/fire: the workspace FIRE settings, defaults filled in. */
export const GET: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    return successResponse(await fireSettingsService.get(auth.workspaceId));
  } catch (error) {
    return routeErrorResponse(error, 'fetch FIRE settings');
  }
};

/** PUT /api/settings/fire: partial update; a field left out keeps its value. Any member may write. */
export const PUT: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const body = await validateBody(context.request, updateFireSettingsSchema);
    if (isValidationError(body)) {
      return errorResponse('Validation failed', 400, 'VALIDATION_ERROR', body.error.issues);
    }
    return successResponse(await fireSettingsService.update(auth.workspaceId, body.data));
  } catch (error) {
    return routeErrorResponse(error, 'update FIRE settings');
  }
};
