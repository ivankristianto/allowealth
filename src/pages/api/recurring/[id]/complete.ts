import type { APIRoute } from 'astro';
import {
  errorResponse,
  getWorkspaceUser,
  routeErrorResponse,
  successResponse,
} from '@/lib/api-utils';
import { recurringTemplateService } from '@/services';

/** POST /api/recurring/:id/complete: end a template that a holding's schedule now covers. */
export const POST: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const id = context.params.id;
    if (!id) return errorResponse('Recurring template ID is required', 400);
    return successResponse(
      await recurringTemplateService.complete(id, auth.workspaceId, auth.userId)
    );
  } catch (error) {
    return routeErrorResponse(error, 'complete recurring template');
  }
};
