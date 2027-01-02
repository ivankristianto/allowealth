import type { APIRoute } from 'astro';
import {
  errorResponse,
  getWorkspaceUser,
  isValidationError,
  routeErrorResponse,
  successResponse,
  validateBody,
} from '@/lib/api-utils';
import { validateQuery } from '@/lib/api-utils';
import { linkReceiptSchema, receiptCandidatesQuerySchema } from '@/lib/contracts/schedule';
import { scheduleService } from '@/services';

/** GET /api/schedule/receipts?account_id=&month=: transactions that can be linked to the holding. */
export const GET: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const query = validateQuery(context.url, receiptCandidatesQuerySchema);
    if (isValidationError(query)) {
      return errorResponse('Validation failed', 400, 'VALIDATION_ERROR', query.error.issues);
    }
    return successResponse(
      await scheduleService.listReceiptCandidates(
        auth.workspaceId,
        query.data.account_id,
        query.data.month
      )
    );
  } catch (error) {
    return routeErrorResponse(error, 'fetch receipts');
  }
};

/** POST /api/schedule/receipts: mark an income transaction as a payout of a holding. */
export const POST: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const body = await validateBody(context.request, linkReceiptSchema);
    if (isValidationError(body)) {
      return errorResponse('Validation failed', 400, 'VALIDATION_ERROR', body.error.issues);
    }
    return successResponse(
      await scheduleService.linkReceipt(auth.workspaceId, auth.userId, body.data),
      201
    );
  } catch (error) {
    return routeErrorResponse(error, 'link receipt');
  }
};
