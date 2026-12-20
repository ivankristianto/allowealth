import type { APIRoute } from 'astro';
import {
  errorResponse,
  getWorkspaceUser,
  routeErrorResponse,
  successResponse,
} from '@/lib/api-utils';
import { scheduleService } from '@/services';

/** DELETE /api/schedule/receipts/:transactionId: unlink a receipt from its holding. */
export const DELETE: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const { transactionId } = context.params;
    if (!transactionId || !(await scheduleService.unlinkReceipt(auth.workspaceId, transactionId))) {
      return errorResponse('Receipt link not found', 404, 'NOT_FOUND');
    }
    return successResponse({ transaction_id: transactionId });
  } catch (error) {
    return routeErrorResponse(error, 'unlink receipt');
  }
};
