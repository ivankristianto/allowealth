import type { APIRoute } from 'astro';
import { accountService } from '@/services';
import {
  successResponse,
  errorResponse,
  validateBody,
  getWorkspaceUser,
  isValidationError,
  retryIdentityOf,
} from '@/lib/api-utils';
import { logError } from '@/lib/utils';
import { ServiceError } from '@/services/service-errors';
import {
  check,
  forward,
  isoDate,
  maxLength,
  minLength,
  object,
  optional,
  pipe,
  string,
} from 'valibot';
import { positiveAmountSchema } from '@/lib/validation/amount';
import { alreadyIncludedInSchema } from '@/lib/validation/transactions';

const transferSchema = pipe(
  object({
    fromAccountId: pipe(string(), minLength(1)),
    toAccountId: pipe(string(), minLength(1)),
    amount: positiveAmountSchema(),
    toAmount: optional(positiveAmountSchema('Amount received')),
    notes: optional(pipe(string(), maxLength(500))),
    cardStatementDate: optional(pipe(string(), isoDate('Bill must be a YYYY-MM-DD date'))),
    alreadyIncludedIn: alreadyIncludedInSchema,
  }),
  forward(
    check(
      (data) => data.fromAccountId !== data.toAccountId,
      'Source and destination must be different'
    ),
    ['toAccountId'] as const
  )
);

export const POST: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const retry = retryIdentityOf(context.request, auth.userId);
    const validation = await validateBody(context.request, transferSchema);

    if (isValidationError(validation)) {
      return errorResponse('Validation failed', 400, 'VALIDATION_ERROR', validation.error.issues);
    }

    const {
      fromAccountId,
      toAccountId,
      amount,
      toAmount,
      notes,
      cardStatementDate,
      alreadyIncludedIn,
    } = validation.data;
    const { transactionId } = await accountService.transfer(
      fromAccountId,
      toAccountId,
      amount,
      auth.workspaceId,
      {
        createdByUserId: auth.userId,
        description: notes,
        cardStatementDate,
        toAmount,
        alreadyIncludedIn,
        asksAboutSameDay: true,
        retry,
      }
    );

    return successResponse(
      { fromAccountId, toAccountId, amount, ...(toAmount && { toAmount }), transactionId },
      201
    );
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return errorResponse('Unauthorized', 401);
    }
    if (error instanceof ServiceError) {
      return errorResponse(error.message, error.statusCode, error.code, error.details);
    }
    logError('Error transferring between accounts', error);
    return errorResponse('Failed to transfer', 500);
  }
};
