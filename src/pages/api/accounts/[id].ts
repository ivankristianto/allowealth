import type { APIRoute } from 'astro';
import {
  check,
  forward,
  maxLength,
  minLength,
  object,
  optional,
  picklist,
  pipe,
  string,
} from 'valibot';
import {
  CARD_TERMS_PAIR_MESSAGE,
  cardTermsEntries,
  hasCardTermsPair,
} from '@/lib/validation/card-terms';
import { accountService, accountCategoryService, scheduleService } from '@/services';
import { faceValueFields } from '@/lib/accounts/bond-values';
import {
  successResponse,
  errorResponse,
  validateBody,
  getWorkspaceUser,
  isValidationError,
} from '@/lib/api-utils';
import { logError } from '@/lib/utils';
import { ACCOUNT_TYPE_LABELS, type AccountType } from '@/lib/types/account';
import {
  ACCOUNT_TYPE_CATEGORY_MISMATCH,
  ACCOUNT_TYPE_CATEGORY_MISMATCH_MESSAGE,
  DEFAULT_CATEGORY_NAME_BY_TYPE,
  categoryAcceptsExplicitType,
  isExplicitAccountType,
  resolveAccountTypeForCategory,
} from '@/lib/constants/account-categories';
import { getCacheManager, CacheTags } from '@/lib/cache';
import { ServiceError } from '@/services/service-errors';
import { AVAILABLE_CURRENCIES } from '@/lib/constants/currency';

// Validation schemas

const updateAccountSchema = pipe(
  object({
    name: optional(pipe(string(), minLength(1), maxLength(255))),
    categoryId: optional(pipe(string(), minLength(1))),
    type: optional(picklist(Object.keys(ACCOUNT_TYPE_LABELS) as [AccountType, ...AccountType[]])),
    currency: optional(picklist(AVAILABLE_CURRENCIES)),
    ...cardTermsEntries,
  }),
  forward(
    check((data) => hasCardTermsPair(data), CARD_TERMS_PAIR_MESSAGE),
    ['dueDay'] as const
  )
);

/**
 * GET /api/accounts/:id
 * Get a single account by ID
 */
export const GET: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const { id } = context.params;

    if (!id) {
      return errorResponse('Account ID is required', 400);
    }

    const account = await accountService.findById(id, auth.workspaceId);

    if (!account) {
      return errorResponse('Account not found', 404);
    }

    const bondTerms = await scheduleService.bondTerms(auth.workspaceId);
    return successResponse({ ...account, ...faceValueFields(account.type, bondTerms.get(id)) });
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return errorResponse('Unauthorized', 401);
    }
    const errorId = logError('Error fetching account', error);
    return errorResponse('Failed to fetch account', 500, 'INTERNAL_ERROR', { errorId });
  }
};

/**
 * PUT /api/accounts/:id
 * Update an account
 */
export const PUT: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const { id } = context.params;

    if (!id) {
      return errorResponse('Account ID is required', 400);
    }

    const validation = await validateBody(context.request, updateAccountSchema);

    if (isValidationError(validation)) {
      return errorResponse('Validation failed', 400, 'VALIDATION_ERROR', validation.error.issues);
    }

    let resolvedType = validation.data.type;
    let resolvedCategoryId: string | null | undefined = undefined;

    if (validation.data.categoryId) {
      const category = await accountCategoryService.findById(
        validation.data.categoryId,
        auth.workspaceId
      );
      if (!category) {
        return errorResponse('Category not found', 404);
      }
      const current = await accountService.findById(id, auth.workspaceId);
      if (!current) {
        return errorResponse('Account not found', 404);
      }
      const type = resolveAccountTypeForCategory(category, validation.data.type, current.type);
      if (!type) {
        return errorResponse(
          ACCOUNT_TYPE_CATEGORY_MISMATCH_MESSAGE,
          400,
          ACCOUNT_TYPE_CATEGORY_MISMATCH
        );
      }
      resolvedCategoryId = category.id;
      resolvedType = type;
    } else if (isExplicitAccountType(validation.data.type)) {
      // No default category stands for these types, so the account stays where it is filed.
      const current = await accountService.findById(id, auth.workspaceId);
      if (!current) {
        return errorResponse('Account not found', 404);
      }
      const category = current.category_id
        ? await accountCategoryService.findById(current.category_id, auth.workspaceId)
        : null;
      if (category && !categoryAcceptsExplicitType(category)) {
        return errorResponse(
          ACCOUNT_TYPE_CATEGORY_MISMATCH_MESSAGE,
          400,
          ACCOUNT_TYPE_CATEGORY_MISMATCH
        );
      }
    } else if (
      validation.data.type === 'other' &&
      isExplicitAccountType((await accountService.findById(id, auth.workspaceId))?.type)
    ) {
      // Clears an explicit type and leaves the account in the category it is filed under
      resolvedType = 'other';
    } else if (validation.data.type) {
      const categoryName = DEFAULT_CATEGORY_NAME_BY_TYPE.get(validation.data.type);
      if (categoryName) {
        const category = await accountCategoryService.findByName(categoryName, auth.workspaceId);
        resolvedCategoryId = category?.id || null;
      }
    }

    const account = await accountService.update(id, auth.workspaceId, {
      name: validation.data.name,
      currency: validation.data.currency,
      type: resolvedType,
      category_id: resolvedCategoryId,
      statement_day: validation.data.statementDay,
      due_day: validation.data.dueDay,
    });

    if (!account) {
      return errorResponse('Account not found', 404);
    }

    // Invalidate layout cache since accounts changed (best-effort)
    try {
      const cache = getCacheManager();
      await cache.invalidateByTags([CacheTags.workspace(auth.workspaceId)]);
    } catch (cacheError) {
      logError(
        `Failed to invalidate cache after account update [workspaceId=${auth.workspaceId}, accountId=${id}]`,
        cacheError
      );
    }

    return successResponse(account);
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return errorResponse('Unauthorized', 401);
    }
    if (error instanceof ServiceError) {
      return errorResponse(error.message, error.statusCode, error.code);
    }
    const errorId = logError('Error updating account', error);
    return errorResponse('Failed to update account', 500, 'INTERNAL_ERROR', { errorId });
  }
};

/**
 * DELETE /api/accounts/:id
 * Close an account account (DELETE alias for backwards compatibility)
 */
export const DELETE: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const { id } = context.params;

    if (!id) {
      return errorResponse('Account ID is required', 400);
    }

    await accountService.close(id, auth.workspaceId, auth.userId);

    // Invalidate layout cache since accounts changed (best-effort)
    try {
      const cache = getCacheManager();
      await cache.invalidateByTags([CacheTags.workspace(auth.workspaceId)]);
    } catch (cacheError) {
      logError(
        `Failed to invalidate cache after account delete [workspaceId=${auth.workspaceId}, accountId=${id}]`,
        cacheError
      );
    }

    return successResponse({ message: 'Account deactivated successfully' });
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return errorResponse('Unauthorized', 401);
    }
    if (error instanceof ServiceError) {
      return errorResponse(error.message, error.statusCode, error.code);
    }
    const errorId = logError('Error closing account', error);
    return errorResponse('Failed to close account', 500, 'INTERNAL_ERROR', { errorId });
  }
};
