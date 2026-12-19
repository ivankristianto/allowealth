import type { APIRoute } from 'astro';
import {
  errorResponse,
  getWorkspaceUser,
  isValidationError,
  routeErrorResponse,
  successResponse,
  validateBody,
} from '@/lib/api-utils';
import { upsertScheduleSchema } from '@/lib/contracts/schedule';
import { scheduleService } from '@/services';

/** GET /api/accounts/:id/schedule: the holding's terms, hand edits and rate changes. */
export const GET: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const { id } = context.params;
    if (!id) return errorResponse('Account ID is required', 400);
    return successResponse(await scheduleService.getDetail(auth.workspaceId, id));
  } catch (error) {
    return routeErrorResponse(error, 'fetch account schedule');
  }
};

/** PUT /api/accounts/:id/schedule: create or replace the terms. */
export const PUT: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const { id } = context.params;
    if (!id) return errorResponse('Account ID is required', 400);
    const body = await validateBody(context.request, upsertScheduleSchema);
    if (isValidationError(body)) {
      return errorResponse('Validation failed', 400, 'VALIDATION_ERROR', body.error.issues);
    }
    return successResponse(
      await scheduleService.upsert(auth.workspaceId, auth.userId, id, body.data)
    );
  } catch (error) {
    return routeErrorResponse(error, 'save account schedule');
  }
};

/** DELETE /api/accounts/:id/schedule: remove the schedule, its hand edits and receipt links. */
export const DELETE: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const { id } = context.params;
    if (!id || !(await scheduleService.remove(auth.workspaceId, id))) {
      return errorResponse('Schedule not found', 404, 'NOT_FOUND');
    }
    return successResponse({ account_id: id });
  } catch (error) {
    return routeErrorResponse(error, 'delete account schedule');
  }
};
