import type { APIRoute } from 'astro';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import ScheduledIncomePartial from '@/components/partials/ScheduledIncomePartial.astro';
import {
  errorResponse,
  getWorkspaceUser,
  isValidationError,
  routeErrorResponse,
  successResponse,
  validateBody,
  validateQuery,
} from '@/lib/api-utils';
import {
  HTML_RENDER_REQUEST_REQUIRED_MESSAGE,
  createRenderHelper,
  isRejectedHtmlRenderRequest,
} from '@/lib/api/renderResponse';
import { openPaymentsQuerySchema, recordPaymentSchema } from '@/lib/contracts/schedule';
import { logError } from '@/lib/logger';
import { ServiceError, scheduleService } from '@/services';

/** GET /api/schedule/payments: payment months the schedule still expects, up to next month. */
export const GET: APIRoute = async (context) => {
  const render = createRenderHelper(context.url, context.request);
  if (render.wantsHtml() && isRejectedHtmlRenderRequest(context.url, context.request)) {
    return render.error(HTML_RENDER_REQUEST_REQUIRED_MESSAGE, 403);
  }
  try {
    const auth = getWorkspaceUser(context);
    const query = validateQuery(context.url, openPaymentsQuerySchema);
    if (isValidationError(query)) {
      return errorResponse('Validation failed', 400, 'VALIDATION_ERROR', query.error.issues);
    }
    const open = await scheduleService.listOpenPayments(auth.workspaceId, {
      accountId: query.data.account_id,
    });
    if (!render.wantsHtml()) return successResponse(open);

    const container = await AstroContainer.create();
    return render.html(await container.renderToString(ScheduledIncomePartial, { props: { open } }));
  } catch (error) {
    if (!render.wantsHtml()) return routeErrorResponse(error, 'fetch scheduled payments');
    if (error instanceof Error && error.message === 'Unauthorized') {
      return render.error('Unauthorized', 401);
    }
    if (error instanceof ServiceError) return render.error(error.message, error.statusCode);
    logError('Failed to render scheduled payments', error);
    return render.error('Failed to load scheduled income', 500);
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
