import type { APIRoute } from 'astro';
import { maxLength, minLength, object, optional, pipe, safeParse, string } from 'valibot';
import { transferService } from '@/services';
import {
  errorResponse,
  getWorkspaceUser,
  isValidationError,
  successResponse,
  validateBody,
} from '@/lib/api-utils';
import { logError } from '@/lib/utils';
import { ServiceError } from '@/services/service-errors';
import { positiveAmountSchema } from '@/lib/validation/amount';
import {
  alreadyIncludedInSchema,
  dateStringValidation,
  transactionIdSchema,
} from '@/lib/validation/transactions';

const updateTransferSchema = object({
  fromAccountId: pipe(string(), minLength(1)),
  toAccountId: pipe(string(), minLength(1)),
  amount: positiveAmountSchema(),
  toAmount: optional(positiveAmountSchema('Amount received')),
  notes: optional(pipe(string(), maxLength(500))),
  transactionDate: optional(dateStringValidation),
  alreadyIncludedIn: alreadyIncludedInSchema,
});

export const GET: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const id = safeParse(transactionIdSchema, context.params.id);
    if (!id.success) return errorResponse('Invalid transaction ID', 400, 'VALIDATION_ERROR');
    return successResponse(await transferService.savedAnswer(id.output, auth.workspaceId));
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return errorResponse('Unauthorized', 401);
    }
    if (error instanceof ServiceError) {
      return errorResponse(error.message, error.statusCode, error.code);
    }
    logError('Error reading transfer', error);
    return errorResponse('Failed to read transfer', 500);
  }
};

export const PUT: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const id = safeParse(transactionIdSchema, context.params.id);
    if (!id.success) return errorResponse('Invalid transaction ID', 400, 'VALIDATION_ERROR');

    const validation = await validateBody(context.request, updateTransferSchema);
    if (isValidationError(validation)) {
      return errorResponse('Validation failed', 400, 'VALIDATION_ERROR', validation.error.issues);
    }

    const {
      fromAccountId,
      toAccountId,
      amount,
      toAmount,
      notes,
      transactionDate,
      alreadyIncludedIn,
    } = validation.data;
    const { transactionId } = await transferService.update(
      id.output,
      auth.workspaceId,
      auth.userId,
      {
        fromAccountId,
        toAccountId,
        amount,
        toAmount,
        description: notes?.trim(),
        transactionDate: transactionDate ? new Date(`${transactionDate}T00:00:00.000Z`) : undefined,
        alreadyIncludedIn,
        asksAboutSameDay: true,
      }
    );
    return successResponse({
      fromAccountId,
      toAccountId,
      amount,
      ...(toAmount && { toAmount }),
      transactionId,
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return errorResponse('Unauthorized', 401);
    }
    if (error instanceof ServiceError) {
      return errorResponse(error.message, error.statusCode, error.code);
    }
    logError('Error updating transfer', error);
    return errorResponse('Failed to update transfer', 500);
  }
};
