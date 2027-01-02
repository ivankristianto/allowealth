import type { APIRoute } from 'astro';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import {
  createRenderHelper,
  HTML_RENDER_REQUEST_REQUIRED_MESSAGE,
  isRejectedHtmlRenderRequest,
} from '@/lib/api/renderResponse';
import { renderPartials } from '@/lib/islands/partials';
import { getReportPeriods, isAvailableReportPeriod } from '@/lib/reporting/report-view';
import { loadMemberReport } from '@/lib/reporting/member-report';
import MemberReportPartial from '@/components/partials/MemberReportPartial.astro';
import { reportService, workspaceMetaService } from '@/services';
import { successResponse, errorResponse, getWorkspaceUser } from '@/lib/api-utils';
import { logError } from '@/lib/utils';
import { validatePeriod } from '@/lib/utils/period-validation';
import { isValidCurrency } from '@/lib/constants/currency';

/**
 * GET /api/reports/members
 * Get per-member spending summary for a period
 *
 * Query params:
 *   - range: 'monthly' | 'yearly' (required)
 *   - period: string (required) - 'YYYY-MM' for monthly, 'YYYY' for yearly
 *   - currency: Currency (optional, defaults to 'IDR')
 */
export const GET: APIRoute = async (context) => {
  const render = createRenderHelper(context.url, context.request);
  if (isRejectedHtmlRenderRequest(context.url, context.request)) {
    return render.error(HTML_RENDER_REQUEST_REQUIRED_MESSAGE, 403);
  }
  try {
    const auth = getWorkspaceUser(context);
    const { url } = context;

    const range = url.searchParams.get('range') as 'monthly' | 'yearly' | null;
    const period = url.searchParams.get('period');
    const currencyParam = url.searchParams.get('currency');
    const workspaceCurrencyConfig = await workspaceMetaService.getWorkspaceCurrencies(
      auth.workspaceId
    );
    const allowedCurrencies = [
      workspaceCurrencyConfig.primary,
      ...(workspaceCurrencyConfig.secondary ? [workspaceCurrencyConfig.secondary] : []),
    ];
    const currency =
      currencyParam && isValidCurrency(currencyParam) && allowedCurrencies.includes(currencyParam)
        ? currencyParam
        : workspaceCurrencyConfig.primary;

    if (!range || (range !== 'monthly' && range !== 'yearly')) {
      return errorResponse("Invalid range. Must be 'monthly' or 'yearly'.", 400, 'INVALID_RANGE');
    }

    if (!period || typeof period !== 'string' || period.trim() === '') {
      return errorResponse('Period parameter is required.', 400, 'MISSING_PERIOD');
    }

    try {
      validatePeriod(period, range);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Invalid period format.';
      return errorResponse(message, 400, 'INVALID_PERIOD');
    }

    if (
      currencyParam &&
      (!isValidCurrency(currencyParam) || !allowedCurrencies.includes(currencyParam))
    ) {
      return errorResponse(
        'Invalid currency. Must match this workspace configured currencies.',
        400,
        'INVALID_CURRENCY'
      );
    }

    if (render.wantsHtml()) {
      const periods = getReportPeriods(await workspaceMetaService.getTimezone(auth.workspaceId));
      if (!isAvailableReportPeriod(period, range, periods)) {
        return render.error('The requested report period is unavailable.', 400);
      }
      const data = await loadMemberReport(
        auth.workspaceId,
        { range, period, currency },
        url.searchParams.get('user_id') || undefined
      );
      if (!data) return render.error('The selected member is unavailable.', 404);
      const container = await AstroContainer.create();
      const members = await container.renderToString(MemberReportPartial, {
        props: { data, currency, range, period },
      });
      return render.html(renderPartials({ members }));
    }

    const summary = await reportService.getMemberSummary(auth.workspaceId, period, range, currency);

    return successResponse(summary);
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return errorResponse('Unauthorized', 401, 'UNAUTHORIZED');
    }
    logError('Error fetching member summary', error);
    if (render.wantsHtml()) return render.error('Failed to fetch member spending', 500);
    return errorResponse('Failed to fetch member summary', 500, 'INTERNAL_ERROR');
  }
};
