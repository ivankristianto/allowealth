import type { APIRoute } from 'astro';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { workspaceMetaService, RecurringServiceError, ServiceError } from '@/services';
import { errorResponse, getWorkspaceUser } from '@/lib/api-utils';
import { logError } from '@/lib/logger';
import {
  HTML_RENDER_REQUEST_REQUIRED_MESSAGE,
  createRenderHelper,
  isRejectedHtmlRenderRequest,
} from '@/lib/api/renderResponse';
import { renderPartials } from '@/lib/islands/partials';
import {
  RECURRING_OVERVIEW_PARTIALS,
  loadRecurringOverview,
  recurringViewParts,
} from '@/lib/recurring/overview';
import {
  formatRecurringMonthLabel,
  parseRecurringOverviewParams,
  writeRecurringOverviewParams,
} from '@/lib/recurring/overview-params';
import RecurringStatsPartial from '@/components/partials/RecurringStatsPartial.astro';
import ScheduledIncomeDuplicates from '@/components/molecules/ScheduledIncomeDuplicates.astro';
import RecurringPendingListPartial from '@/components/partials/RecurringPendingListPartial.astro';
import RecurringCalendarPartial from '@/components/partials/RecurringCalendarPartial.astro';
import RecurringTemplateListPartial from '@/components/partials/RecurringTemplateListPartial.astro';
import RecurringUpcomingListPartial from '@/components/partials/RecurringUpcomingListPartial.astro';

/**
 * GET /api/recurring/overview?_render=html
 * The /recurring page's regions in one response, for its island group. Browser-only: there is
 * no JSON form, since /api/recurring, /occurrences, /calendar and /stats already serve the data.
 */
export const GET: APIRoute = async (context) => {
  const { url } = context;
  const render = createRenderHelper(url, context.request);

  if (isRejectedHtmlRenderRequest(url, context.request)) {
    return render.error(HTML_RENDER_REQUEST_REQUIRED_MESSAGE, 403);
  }
  if (!render.wantsHtml()) {
    return errorResponse('This route only serves HTML partials (_render=html)', 400);
  }

  const parts = RECURRING_OVERVIEW_PARTIALS[url.searchParams.get('_partial') || 'all'];
  if (!parts) {
    const valid = Object.keys(RECURRING_OVERVIEW_PARTIALS).join(', ');
    return render.error(`Invalid _partial parameter. Must be one of: ${valid}.`, 400);
  }

  try {
    const auth = getWorkspaceUser(context);
    const todayIso = await workspaceMetaService.getWorkspaceToday(auth.workspaceId);
    const params = parseRecurringOverviewParams(url.searchParams, todayIso.slice(0, 7));
    const monthLabel = formatRecurringMonthLabel(params.month);
    const [year, month] = params.month.split('-').map(Number);

    const data = await loadRecurringOverview(
      auth.workspaceId,
      params,
      recurringViewParts(params.view, parts),
      context.locals.perf
    );

    const container = await AstroContainer.create();
    const html: Record<string, string> = {};
    if (data.summary) {
      html.stats = await container.renderToString(RecurringStatsPartial, {
        props: { summary: data.summary, monthLabel },
      });
      // Always sent with the totals, so the island group finds the region even when it is empty
      html.duplicates = await container.renderToString(ScheduledIncomeDuplicates, {
        props: { templates: data.duplicates ?? [] },
      });
    }
    if (data.pending) {
      html.pending = await container.renderToString(RecurringPendingListPartial, {
        props: {
          ...data.pending,
          monthLabel,
          todayIso,
          typeFilter: params.pending,
        },
      });
    }
    if (data.calendar) {
      html.calendar = await container.renderToString(RecurringCalendarPartial, {
        props: {
          calendarData: data.calendar.days,
          scheduledPayments: data.calendar.scheduled.payments,
          receivedPayments: data.calendar.scheduled.received,
          year,
          month,
          todayIso,
        },
      });
    }
    if (data.upcoming) {
      html.upcoming = await container.renderToString(RecurringUpcomingListPartial, {
        props: { months: data.upcoming.months },
      });
    }
    if (data.templates) {
      const pageParams = writeRecurringOverviewParams(new URLSearchParams(), params);
      html.templates = await container.renderToString(RecurringTemplateListPartial, {
        request: new Request(new URL(`/recurring?${pageParams}`, url)),
        props: { ...data.templates, search: params.search },
      });
    }

    return render.html(renderPartials(html));
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return render.error('Unauthorized', 401);
    }
    if (error instanceof RecurringServiceError || error instanceof ServiceError) {
      return render.error(error.message, error.statusCode);
    }
    logError('Error loading recurring overview', error);
    return render.error('Failed to load recurring overview', 500);
  }
};
