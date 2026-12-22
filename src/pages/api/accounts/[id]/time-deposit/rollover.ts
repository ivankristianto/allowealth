import type { APIRoute } from 'astro';
import {
  errorResponse,
  getWorkspaceUser,
  isValidationError,
  routeErrorResponse,
  successResponse,
  validateBody,
} from '@/lib/api-utils';
import { rolloverDepositSchema } from '@/lib/contracts/time-deposit';
import { timeDepositService } from '@/services';

export const POST: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const { id } = context.params;
    if (!id) return errorResponse('Account ID is required', 400);
    const body = await validateBody(context.request, rolloverDepositSchema);
    if (isValidationError(body)) {
      return errorResponse('Validation failed', 400, 'VALIDATION_ERROR', body.error.issues);
    }
    return successResponse(
      await timeDepositService.rollover(auth.workspaceId, auth.userId, id, body.data)
    );
  } catch (error) {
    return routeErrorResponse(error, 'roll over the deposit');
  }
};
