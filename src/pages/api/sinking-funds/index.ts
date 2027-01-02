import type { APIRoute } from 'astro';
import {
  errorResponse,
  getWorkspaceUser,
  isValidationError,
  routeErrorResponse,
  successResponse,
  validateBody,
} from '@/lib/api-utils';
import { createSinkingFundSchema } from '@/lib/contracts/fire-analytics';
import { sinkingFundService } from '@/services';

/** GET /api/sinking-funds: every fund of the workspace with its reserved amount as of today. */
export const GET: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    return successResponse(await sinkingFundService.list(auth.workspaceId));
  } catch (error) {
    return routeErrorResponse(error, 'fetch sinking funds');
  }
};

/** POST /api/sinking-funds: create a fund. */
export const POST: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const body = await validateBody(context.request, createSinkingFundSchema);
    if (isValidationError(body)) {
      return errorResponse('Validation failed', 400, 'VALIDATION_ERROR', body.error.issues);
    }
    const fund = await sinkingFundService.create(auth.workspaceId, auth.userId, body.data);
    return successResponse(fund, 201);
  } catch (error) {
    return routeErrorResponse(error, 'create sinking fund');
  }
};
