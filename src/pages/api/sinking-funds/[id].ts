import type { APIRoute } from 'astro';
import {
  errorResponse,
  getWorkspaceUser,
  isValidationError,
  routeErrorResponse,
  successResponse,
  validateBody,
} from '@/lib/api-utils';
import { updateSinkingFundSchema } from '@/lib/contracts/fire-analytics';
import { sinkingFundService } from '@/services';

/** PUT /api/sinking-funds/:id: partial update. */
export const PUT: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const { id } = context.params;
    const body = await validateBody(context.request, updateSinkingFundSchema);
    if (isValidationError(body)) {
      return errorResponse('Validation failed', 400, 'VALIDATION_ERROR', body.error.issues);
    }
    const fund = id ? await sinkingFundService.update(auth.workspaceId, id, body.data) : null;
    if (!fund) {
      return errorResponse('Sinking fund not found', 404, 'NOT_FOUND');
    }
    return successResponse(fund);
  } catch (error) {
    return routeErrorResponse(error, 'update sinking fund');
  }
};

/** DELETE /api/sinking-funds/:id */
export const DELETE: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const { id } = context.params;
    if (!id || !(await sinkingFundService.delete(auth.workspaceId, id))) {
      return errorResponse('Sinking fund not found', 404, 'NOT_FOUND');
    }
    return successResponse({ id });
  } catch (error) {
    return routeErrorResponse(error, 'delete sinking fund');
  }
};
