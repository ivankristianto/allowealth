import type { APIRoute } from 'astro';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import FireNextDepositPartial from '@/components/partials/FireNextDepositPartial.astro';
import FireDepositSplitPartial from '@/components/partials/FireDepositSplitPartial.astro';
import {
  HTML_RENDER_REQUEST_REQUIRED_MESSAGE,
  createRenderHelper,
  isRejectedHtmlRenderRequest,
} from '@/lib/api/renderResponse';
import {
  errorResponse,
  getWorkspaceUser,
  isValidationError,
  routeErrorResponse,
  successResponse,
  validateQuery,
} from '@/lib/api-utils';
import { nextDepositRequestSchema } from '@/lib/contracts/fire-analytics';
import { renderPartials } from '@/lib/islands/partials';
import { analyticsService } from '@/services';

export const GET: APIRoute = async (context) => {
  const render = createRenderHelper(context.url, context.request);
  if (isRejectedHtmlRenderRequest(context.url, context.request)) {
    return render.error(HTML_RENDER_REQUEST_REQUIRED_MESSAGE, 403);
  }
  try {
    const auth = getWorkspaceUser(context);
    const query = validateQuery(context.url, nextDepositRequestSchema);
    if (isValidationError(query)) {
      return errorResponse('Validation failed', 400, 'VALIDATION_ERROR', query.error.issues);
    }
    const data = await analyticsService.getNextDeposit(auth.workspaceId, query.data);
    if (!render.wantsHtml()) return successResponse(data);

    const container = await AstroContainer.create();
    const splitOnly = context.url.searchParams.get('_partial') === 'split';
    const html = await container.renderToString(
      splitOnly ? FireDepositSplitPartial : FireNextDepositPartial,
      { props: { data } }
    );
    return render.html(renderPartials(splitOnly ? { split: html } : { deposit: html }));
  } catch (error) {
    return routeErrorResponse(error, 'split the next deposit');
  }
};
