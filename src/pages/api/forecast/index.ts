import type { APIRoute } from 'astro';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { getForecastRealityCheckData, loadForecastPage } from '@/lib/forecast/server';
import { successResponse, errorResponse, getWorkspaceUser } from '@/lib/api-utils';
import {
  HTML_RENDER_REQUEST_REQUIRED_MESSAGE,
  createRenderHelper,
  isRejectedHtmlRenderRequest,
} from '@/lib/api/renderResponse';
import { renderPartials } from '@/lib/islands/partials';
import { logError } from '@/lib/utils';
import ForecastAssumptionsSummaryPartial from '@/components/partials/ForecastAssumptionsSummaryPartial.astro';
import ForecastTrajectorySummaryPartial from '@/components/partials/ForecastTrajectorySummaryPartial.astro';
import ForecastTrajectoryPartial from '@/components/partials/ForecastTrajectoryPartial.astro';
import ForecastGainsPartial from '@/components/partials/ForecastGainsPartial.astro';
import ForecastLedgerPartial from '@/components/partials/ForecastLedgerPartial.astro';

/**
 * GET /api/forecast
 * JSON: the saved-assumption forecast reality check. With _render=html: the /forecast summary,
 * assumptions, trajectory, gains and ledger partials, in the workspace currency.
 */
export const GET: APIRoute = async (context) => {
  const render = createRenderHelper(context.url, context.request);
  if (isRejectedHtmlRenderRequest(context.url, context.request)) {
    return render.error(HTML_RENDER_REQUEST_REQUIRED_MESSAGE, 403);
  }

  try {
    const auth = getWorkspaceUser(context);

    if (render.wantsHtml()) {
      const page = await loadForecastPage(auth.workspaceId);
      const props = { forecast: page.forecast, error: page.error, currency: page.currency };
      const container = await AstroContainer.create();
      return render.html(
        renderPartials({
          assumptions: await container.renderToString(ForecastAssumptionsSummaryPartial, {
            props: { assumptions: page.assumptions, currency: page.currency },
          }),
          summary: await container.renderToString(ForecastTrajectorySummaryPartial, { props }),
          trajectory: await container.renderToString(ForecastTrajectoryPartial, { props }),
          gains: await container.renderToString(ForecastGainsPartial, { props }),
          ledger: await container.renderToString(ForecastLedgerPartial, { props }),
        })
      );
    }

    const result = await getForecastRealityCheckData(auth.workspaceId);
    return successResponse(result);
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return render.wantsHtml()
        ? render.error('Unauthorized', 401)
        : errorResponse('Unauthorized', 401);
    }
    logError('Error calculating forecast', error);
    return render.wantsHtml()
      ? render.error('Failed to calculate forecast', 500)
      : errorResponse('Failed to calculate forecast', 500);
  }
};
