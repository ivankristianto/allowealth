import type { APIRoute } from 'astro';
import {
  errorResponse,
  getWorkspaceUser,
  isValidationError,
  routeErrorResponse,
  successResponse,
  validateBody,
} from '@/lib/api-utils';
import { createRateStepSchema } from '@/lib/contracts/schedule';
import { scheduleService } from '@/services';

/** POST /api/accounts/:id/schedule/rate-steps: a rate that applies from a date onward. */
export const POST: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const { id } = context.params;
    if (!id) return errorResponse('Account ID is required', 400);
    const body = await validateBody(context.request, createRateStepSchema);
    if (isValidationError(body)) {
      return errorResponse('Validation failed', 400, 'VALIDATION_ERROR', body.error.issues);
    }
    return successResponse(await scheduleService.addRateStep(auth.workspaceId, id, body.data), 201);
  } catch (error) {
    return routeErrorResponse(error, 'save rate step');
  }
};
