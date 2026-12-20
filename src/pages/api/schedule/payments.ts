import type { APIRoute } from 'astro';
import {
  errorResponse,
  getWorkspaceUser,
  isValidationError,
  routeErrorResponse,
  successResponse,
  validateBody,
  validateQuery,
} from '@/lib/api-utils';
import { openPaymentsQuerySchema, recordPaymentSchema } from '@/lib/contracts/schedule';
import { scheduleService } from '@/services';

/** GET /api/schedule/payments: payment months the schedule still expects, up to next month. */
export const GET: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const query = validateQuery(context.url, openPaymentsQuerySchema);
    if (isValidationError(query)) {
      return errorResponse('Validation failed', 400, 'VALIDATION_ERROR', query.error.issues);
    }
    const open = await scheduleService.listOpenPayments(auth.workspaceId, {
      accountId: query.data.account_id,
    });
    return successResponse(open);
  } catch (error) {
    return routeErrorResponse(error, 'fetch scheduled payments');
  }
};

/** POST /api/schedule/payments: record an open payment month as income and link it. */
export const POST: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const body = await validateBody(context.request, recordPaymentSchema);
    if (isValidationError(body)) {
      return errorResponse('Validation failed', 400, 'VALIDATION_ERROR', body.error.issues);
    }
    return successResponse(
      await scheduleService.recordPayment(auth.workspaceId, auth.userId, body.data),
      201
    );
  } catch (error) {
    return routeErrorResponse(error, 'record payment');
  }
};
