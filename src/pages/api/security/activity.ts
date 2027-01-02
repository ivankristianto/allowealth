import type { APIRoute } from 'astro';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { maxLength, object, optional, picklist, pipe, string, trim } from 'valibot';
import SecurityActivityItemsPartial from '@/components/partials/SecurityActivityItemsPartial.astro';
import {
  HTML_RENDER_REQUEST_REQUIRED_MESSAGE,
  createRenderHelper,
  isRejectedHtmlRenderRequest,
} from '@/lib/api/renderResponse';
import {
  errorResponse,
  getAuthenticatedUser,
  getWorkspaceUser,
  isValidationError,
  successResponse,
  validateBody,
} from '@/lib/api-utils';
import {
  activityParams,
  parseActivityCursor,
  parseActivityView,
} from '@/lib/security-activity/filters';
import { logError } from '@/lib/utils';
import { auditLogService, workspaceMetaService } from '@/services';
import {
  clientSecurityActivityTypes,
  securityActivityService,
  type ClientSecurityActivityType,
} from '@/services/security-activity.service';

const clientActivitySchema = object({
  type: picklist([...clientSecurityActivityTypes] as [
    ClientSecurityActivityType,
    ...ClientSecurityActivityType[],
  ]),
  entityId: optional(pipe(string(), trim(), maxLength(255))),
});

export const GET: APIRoute = async (context) => {
  const { url } = context;
  const render = createRenderHelper(url, context.request);
  if (isRejectedHtmlRenderRequest(url, context.request)) {
    return render.error(HTML_RENDER_REQUEST_REQUIRED_MESSAGE, 403);
  }
  if (!render.wantsHtml()) {
    return errorResponse('This route only serves HTML partials (_render=html)', 400);
  }

  try {
    const { userId, workspaceId } = getWorkspaceUser(context);
    const { filter, tokenId, before } = parseActivityView(url);
    const through = parseActivityCursor(url.searchParams.get('through'));
    if (!before || !through) return render.error('Invalid activity range', 400);

    const timeZone = await workspaceMetaService.getTimezone(workspaceId);
    const { items, rest } = await auditLogService.listActivityItems(
      { userId, workspaceId, timeZone },
      { filter, tokenId, before, through }
    );
    const container = await AstroContainer.create();
    const html = await container.renderToString(SecurityActivityItemsPartial, {
      props: { items, rest, query: activityParams({ filter, tokenId }).toString() },
    });
    return render.html(html);
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return render.error('Unauthorized', 401);
    }
    logError('Failed to load security activity', error);
    return render.error('Failed to load activity', 500);
  }
};

export const POST: APIRoute = async (context) => {
  try {
    const auth = getAuthenticatedUser(context);
    const validation = await validateBody(context.request, clientActivitySchema);

    if (isValidationError(validation)) {
      return errorResponse('Validation failed', 400, 'VALIDATION_ERROR', validation.error.issues);
    }

    await securityActivityService.logEvent({
      type: validation.data.type,
      userId: auth.userId,
      entityId: validation.data.entityId ?? null,
    });

    return successResponse({ logged: true });
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return errorResponse('Unauthorized', 401);
    }

    logError('Failed to record security activity', error);
    return errorResponse('Failed to record security activity', 500);
  }
};
