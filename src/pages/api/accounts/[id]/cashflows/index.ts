import type { APIRoute } from 'astro';
import { omit } from 'valibot';
import {
  errorResponse,
  getWorkspaceUser,
  isValidationError,
  routeErrorResponse,
  successResponse,
  validateBody,
} from '@/lib/api-utils';
import { createAccountCashflowSchema } from '@/lib/contracts/fire-analytics';
import { accountCashflowService } from '@/services';

// The account comes from the path, so a body cannot name a different one.
const createCashflowBodySchema = omit(createAccountCashflowSchema, ['account_id']);

/** GET /api/accounts/:id/cashflows: the account's contribution ledger, oldest first. */
export const GET: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const { id } = context.params;
    if (!id) {
      return errorResponse('Account ID is required', 400);
    }
    return successResponse(await accountCashflowService.list(auth.workspaceId, id));
  } catch (error) {
    return routeErrorResponse(error, 'fetch account cashflows');
  }
};

/** POST /api/accounts/:id/cashflows: record a contribution, withdrawal or valuation. */
export const POST: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const { id } = context.params;
    if (!id) {
      return errorResponse('Account ID is required', 400);
    }
    const body = await validateBody(context.request, createCashflowBodySchema);
    if (isValidationError(body)) {
      return errorResponse('Validation failed', 400, 'VALIDATION_ERROR', body.error.issues);
    }
    const cashflow = await accountCashflowService.create(auth.workspaceId, auth.userId, {
      ...body.data,
      account_id: id,
    });
    return successResponse(cashflow, 201);
  } catch (error) {
    return routeErrorResponse(error, 'record account cashflow');
  }
};
