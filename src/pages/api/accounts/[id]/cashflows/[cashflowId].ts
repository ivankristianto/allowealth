import type { APIRoute } from 'astro';
import {
  errorResponse,
  getWorkspaceUser,
  routeErrorResponse,
  successResponse,
} from '@/lib/api-utils';
import { accountCashflowService } from '@/services';

/** DELETE /api/accounts/:id/cashflows/:cashflowId: remove one ledger row of that account. */
export const DELETE: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const { id, cashflowId } = context.params;
    if (
      !id ||
      !cashflowId ||
      !(await accountCashflowService.delete(auth.workspaceId, cashflowId, id))
    ) {
      return errorResponse('Cashflow not found', 404, 'NOT_FOUND');
    }
    return successResponse({ id: cashflowId });
  } catch (error) {
    return routeErrorResponse(error, 'delete account cashflow');
  }
};
