import type { APIRoute } from 'astro';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { accountCategoryService, accountService } from '@/services';
import {
  successResponse,
  errorResponse,
  validateBody,
  getWorkspaceUser,
  isValidationError,
} from '@/lib/api-utils';
import { createAccountCategoryAPISchema } from '@/lib/validation';
import { logError } from '@/lib/utils';
import { ServiceError } from '@/services/service-errors';
import {
  HTML_RENDER_REQUEST_REQUIRED_MESSAGE,
  createRenderHelper,
  isRejectedHtmlRenderRequest,
} from '@/lib/api/renderResponse';

import { renderPartials } from '@/lib/islands/partials';
import { loadAccountCategoryTable, parseAccountCategoryTab } from '@/lib/accounts/category-table';
import AccountCategoryCountPartial from '@/components/partials/AccountCategoryCountPartial.astro';
import AccountCategoryTablePartial from '@/components/partials/AccountCategoryTablePartial.astro';

const TABLE_PARTIALS: Record<string, Array<'count' | 'table'>> = {
  all: ['count', 'table'],
  table: ['table'],
};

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
 * GET /api/account-categories
 * JSON: every category, filtered by isLiability and isSystem. With _render=html: the
 * /accounts/categories count and table partials, filtered by search, for the tab in type.
 */
export const GET: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const { url } = context;
    const render = createRenderHelper(url, context.request);
    if (isRejectedHtmlRenderRequest(url, context.request)) {
      return render.error(HTML_RENDER_REQUEST_REQUIRED_MESSAGE, 403);
    }

    if (render.wantsHtml()) {
      const parts = TABLE_PARTIALS[url.searchParams.get('_partial') || 'all'];
      if (!parts) {
        return render.error('Invalid _partial parameter. Must be one of: all, table.', 400);
      }
      const { total, rows } = await loadAccountCategoryTable(
        auth.workspaceId,
        url.searchParams.get('search') ?? ''
      );
      const container = await AstroContainer.create();
      const html: Record<string, string> = {};
      if (parts.includes('count')) {
        html.count = await container.renderToString(AccountCategoryCountPartial, {
          props: { total },
        });
      }
      html.table = await container.renderToString(AccountCategoryTablePartial, {
        props: {
          categories: rows,
          typeFilter: parseAccountCategoryTab(url.searchParams.get('type')),
        },
      });
      return render.html(renderPartials(html));
    }

    const isLiabilityParam = url.searchParams.get('isLiability');
    const isSystemParam = url.searchParams.get('isSystem');

    const filters: { is_liability?: boolean; is_system?: boolean } = {};
    if (isLiabilityParam !== null) {
      filters.is_liability = isLiabilityParam === 'true';
    }
    if (isSystemParam !== null) {
      filters.is_system = isSystemParam === 'true';
    }

    const categories = await accountCategoryService.findAll(auth.workspaceId, filters);
    const counts = await accountService.countByCategory(auth.workspaceId);
    const countMap = new Map(counts.map((row) => [row.category_id, row.count]));

    // Default: Return JSON response
    return successResponse(
      categories.map((category) =>
        toAccountCategoryResponse(category, countMap.get(category.id) || 0)
      )
    );
  } catch (error) {
    const render = createRenderHelper(context.url, context.request);

    if (isRejectedHtmlRenderRequest(context.url, context.request)) {
      return render.error(HTML_RENDER_REQUEST_REQUIRED_MESSAGE, 403);
    }

    if (error instanceof Error && error.message === 'Unauthorized') {
      return render.wantsHtml()
        ? render.error('Unauthorized', 401)
        : errorResponse('Unauthorized', 401);
    }
    logError('Error fetching account categories', error);
    return render.wantsHtml()
      ? render.error('Failed to fetch account categories', 500)
      : errorResponse('Failed to fetch account categories', 500);
  }
};

/**
 * POST /api/account-categories
 * Create a new account category
 * Supports ?_render=html for server-rendered HTML fragments
 */
export const POST: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const render = createRenderHelper(context.url, context.request);

    if (isRejectedHtmlRenderRequest(context.url, context.request)) {
      return render.error(HTML_RENDER_REQUEST_REQUIRED_MESSAGE, 403);
    }

    const validation = await validateBody(context.request, createAccountCategoryAPISchema);

    if (isValidationError(validation)) {
      return render.wantsHtml()
        ? render.error('Validation failed', 400)
        : errorResponse('Validation failed', 400, 'VALIDATION_ERROR', validation.error.issues);
    }

    const category = await accountCategoryService.create({
      workspace_id: auth.workspaceId,
      created_by_user_id: auth.userId,
      name: validation.data.name,
      description: validation.data.description,
      is_liability: validation.data.isLiability,
      is_system: false,
      sort_order: 0,
    });

    // If HTML rendering requested, return updated table
    if (render.wantsHtml()) {
      const container = await AstroContainer.create();

      // Fetch all categories for updated table
      const allCategories = await accountCategoryService.findAll(auth.workspaceId);
      const counts = await accountService.countByCategory(auth.workspaceId);
      const countMap = new Map(counts.map((row) => [row.category_id, row.count]));

      // Get type filter from query params (default: account)
      const typeFilter =
        (context.url.searchParams.get('type') as 'account' | 'liability') || 'account';

      // Build category data for partial
      const categoryData = allCategories.map((cat) => ({
        id: cat.id,
        name: cat.name,
        description: cat.description,
        isLiability: cat.is_liability,
        isSystem: cat.is_system,
        sortOrder: cat.sort_order,
        accountCount: countMap.get(cat.id) || 0,
      }));

      const tableHtml = await container.renderToString(AccountCategoryTablePartial, {
        props: {
          categories: categoryData,
          typeFilter,
        },
      });

      return render.html(`<!-- PARTIAL:table -->\n${tableHtml}`);
    }

    return successResponse(toAccountCategoryResponse(category), 201);
  } catch (error) {
    const render = createRenderHelper(context.url, context.request);

    if (isRejectedHtmlRenderRequest(context.url, context.request)) {
      return render.error(HTML_RENDER_REQUEST_REQUIRED_MESSAGE, 403);
    }

    if (error instanceof Error && error.message === 'Unauthorized') {
      return render.wantsHtml()
        ? render.error('Unauthorized', 401)
        : errorResponse('Unauthorized', 401);
    }
    if (error instanceof ServiceError) {
      return render.wantsHtml()
        ? render.error(error.message, error.statusCode)
        : errorResponse(error.message, error.statusCode, error.code);
    }
    logError('Error creating account category', error);
    return render.wantsHtml()
      ? render.error('Failed to create account category', 500)
      : errorResponse('Failed to create account category', 500);
  }
};
