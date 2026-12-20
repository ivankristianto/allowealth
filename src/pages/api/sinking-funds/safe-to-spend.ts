import type { APIRoute } from 'astro';
import { getWorkspaceUser, routeErrorResponse, successResponse } from '@/lib/api-utils';
import { sinkingFundService } from '@/services';

/** GET /api/sinking-funds/safe-to-spend: liquid cash minus what active funds reserve. */
export const GET: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    return successResponse(await sinkingFundService.getSafeToSpend(auth.workspaceId));
  } catch (error) {
    return routeErrorResponse(error, 'compute safe-to-spend');
  }
};
