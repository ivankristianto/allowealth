import type { APIRoute } from 'astro';
import {
  errorResponse,
  getWorkspaceUser,
  routeErrorResponse,
  successResponse,
} from '@/lib/api-utils';
import { exchangeRateService } from '@/services';

/** DELETE /api/exchange-rates/:id: remove one stored rate. */
export const DELETE: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const { id } = context.params;
    if (!id || !(await exchangeRateService.delete(auth.workspaceId, id))) {
      return errorResponse('Exchange rate not found', 404, 'NOT_FOUND');
    }
    return successResponse({ id });
  } catch (error) {
    return routeErrorResponse(error, 'delete exchange rate');
  }
};
