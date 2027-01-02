import type { APIRoute } from 'astro';
import { accountCategoryService, accountService } from '@/services';
import {
  successResponse,
  errorResponse,
  validateBody,
  getWorkspaceUser,
  isValidationError,
} from '@/lib/api-utils';
import { updateAccountCategoryAPISchema } from '@/lib/validation';
import { logError } from '@/lib/utils';
import { ServiceError } from '@/services/service-errors';

const toAccountCategoryResponse = (category: any, accountCount = 0) => ({
  id: category.id,
  name: category.name,
  description: category.description,
  isLiability: category.is_liability,
  isSystem: category.is_system,
  sortOrder: category.sort_order,
  createdAt: category.created_at,
  updatedAt: category.updated_at,
  accountCount,
});

/**
 * GET /api/account-categories/:id
 * Get a single account category by ID
 */
export const GET: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const { id } = context.params;

    if (!id) {
      return errorResponse('Category ID is required', 400);
    }

    const category = await accountCategoryService.findById(id, auth.workspaceId);

    if (!category) {
      return errorResponse('Category not found', 404);
    }

    const counts = await accountService.countByCategory(auth.workspaceId);
    const accountCount = counts.find((row) => row.category_id === category.id)?.count || 0;

    return successResponse(toAccountCategoryResponse(category, accountCount));
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return errorResponse('Unauthorized', 401);
    }
    logError('Error fetching account category', error);
    return errorResponse('Failed to fetch account category', 500);
  }
};

/**
 * PUT /api/account-categories/:id
 * Update an account category
 */
export const PUT: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const { id } = context.params;
    if (!id) {
      return errorResponse('Category ID is required', 400);
    }

    const validation = await validateBody(context.request, updateAccountCategoryAPISchema);

    if (isValidationError(validation)) {
      return errorResponse('Validation failed', 400, 'VALIDATION_ERROR', validation.error.issues);
    }

    const category = await accountCategoryService.update(id, auth.workspaceId, {
      name: validation.data.name,
      description: validation.data.description,
      is_liability: validation.data.isLiability,
    });

    return successResponse(toAccountCategoryResponse(category));
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return errorResponse('Unauthorized', 401);
    }
    if (error instanceof ServiceError) {
      return errorResponse(error.message, error.statusCode, error.code);
    }
    logError('Error updating account category', error);
    return errorResponse('Failed to update account category', 500);
  }
};

/**
 * DELETE /api/account-categories/:id
 * Delete an account category
 */
export const DELETE: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const { id } = context.params;
    if (!id) {
      return errorResponse('Category ID is required', 400);
    }

    await accountCategoryService.delete(id, auth.workspaceId);

    return successResponse({ message: 'Category deleted successfully' });
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return errorResponse('Unauthorized', 401);
    }
    if (error instanceof ServiceError) {
      return errorResponse(error.message, error.statusCode, error.code);
    }
    logError('Error deleting account category', error);
    return errorResponse('Failed to delete account category', 500);
  }
};
