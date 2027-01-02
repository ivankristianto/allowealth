import type { APIRoute } from 'astro';
import { isoTimestamp, object, optional, pipe, regex, string } from 'valibot';
import { accountService } from '@/services';
import { AccountServiceError } from '@/services/service-errors';
import {
  successResponse,
  errorResponse,
  validateBody,
  getWorkspaceUser,
  isValidationError,
} from '@/lib/api-utils';
import { logError } from '@/lib/utils';

// Validation schema
const updateBalanceSchema = object({
  balance: pipe(string(), regex(/^\d+(\.\d{1,2})?$/, 'Balance must be a valid number')),
  notes: optional(string()),
  // A full ISO 8601 timestamp with a timezone, as Date.toISOString() produces.
  // isoDateTime() would accept only minute precision with no zone.
  recorded_at: optional(pipe(string(), isoTimestamp('Invalid datetime format'))),
});

/**
 * POST /api/accounts/:id/balance
 * Update account balance (creates history entry)
 */
export const POST: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const { id } = context.params;

    if (!id) {
      return errorResponse('Account ID is required', 400);
    }

    const validation = await validateBody(context.request, updateBalanceSchema);

    if (isValidationError(validation)) {
      return errorResponse('Validation failed', 400, 'VALIDATION_ERROR', validation.error.issues);
    }

    const serviceInput = {
      ...validation.data,
      recorded_at: validation.data.recorded_at ? new Date(validation.data.recorded_at) : undefined,
    };
    const account = await accountService.updateBalance(id, auth.workspaceId, serviceInput);

    if (!account) {
      return errorResponse('Account not found', 404);
    }

    return successResponse(account);
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return errorResponse('Unauthorized', 401);
    }
    if (error instanceof AccountServiceError) {
      return errorResponse(error.message, error.statusCode, error.code);
    }
    logError('Error updating account balance', error);
    return errorResponse('Failed to update account balance', 500);
  }
};
