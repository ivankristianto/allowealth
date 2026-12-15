import type { APIRoute } from 'astro';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { reportService, workspaceMetaService, workspaceService } from '@/services';
import { successResponse, errorResponse, getWorkspaceUser } from '@/lib/api-utils';
import { logError } from '@/lib/utils';
import {
  HTML_RENDER_REQUEST_REQUIRED_MESSAGE,
  createRenderHelper,
  isRejectedHtmlRenderRequest,
} from '@/lib/api/renderResponse';
import { loadOverviewWealth } from '@/lib/reporting/overview-wealth';
import { validatePeriod } from '@/lib/utils/period-validation';
import { getReportPeriods, isAvailableReportPeriod } from '@/lib/reporting/report-view';
import { isValidCurrency } from '@/lib/constants/currency';

import OverviewSummaryCardsPartial from '@/components/partials/OverviewSummaryCardsPartial.astro';
import OverviewChartsPartial from '@/components/partials/OverviewChartsPartial.astro';
import OverviewPreviewCardsPartial from '@/components/partials/OverviewPreviewCardsPartial.astro';
import OverviewWealthPartial from '@/components/partials/OverviewWealthPartial.astro';
import ReportSelectorPartial from '@/components/partials/ReportSelectorPartial.astro';
import { renderPartials } from '@/lib/islands/partials';

/**
 * GET /api/reports
 * Overview report endpoint — lightweight summary with preview cards.
 *
 * Query params:
 *   - range: 'monthly' | 'yearly' (required)
 *   - period: string (required) — 'YYYY-MM' for monthly, 'YYYY' for yearly
 *   - currency: Currency (optional, defaults to workspace primary)
 *   - user_id: string (optional) — filter by workspace member
 *   - _render: 'html' | 'json' (optional, defaults to 'json')
 *   - _partial: 'summary' | 'charts' | 'previews' | 'wealth' | 'selector' | 'all' (optional, defaults to 'all')
 */
export const GET: APIRoute = async (context) => {
  const { url } = context;
  const render = createRenderHelper(url, context.request);
  if (isRejectedHtmlRenderRequest(url, context.request)) {
    return render.error(HTML_RENDER_REQUEST_REQUIRED_MESSAGE, 403);
  }

  try {
    const auth = getWorkspaceUser(context);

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

    // Validate _partial
    const VALID_PARTIALS = ['summary', 'charts', 'previews', 'wealth', 'selector', 'all'] as const;
    type PartialType = (typeof VALID_PARTIALS)[number];
    const partialParam = url.searchParams.get('_partial') || 'all';
    if (!VALID_PARTIALS.includes(partialParam as PartialType)) {
      const errorMsg = `Invalid _partial parameter. Must be one of: ${VALID_PARTIALS.join(', ')}.`;
      return render.wantsHtml()
        ? render.error(errorMsg, 400)
        : errorResponse(errorMsg, 400, 'INVALID_PARTIAL');
    }
    const partial = partialParam as PartialType;

    // Validate range
    if (!range || (range !== 'monthly' && range !== 'yearly')) {
      const errorMsg = "Invalid range parameter. Must be 'monthly' or 'yearly'.";
      return render.wantsHtml()
        ? render.error(errorMsg, 400)
        : errorResponse(errorMsg, 400, 'INVALID_RANGE');
    }

    // Validate period
    if (!period || typeof period !== 'string' || period.trim() === '') {
      const errorMsg = 'Period parameter is required.';
      return render.wantsHtml()
        ? render.error(errorMsg, 400)
        : errorResponse(errorMsg, 400, 'MISSING_PERIOD');
    }

    try {
      validatePeriod(period, range);
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : 'Invalid period format.';
      let errorCode = 'INVALID_PERIOD';
      if (errorMsg.includes('format')) errorCode = 'INVALID_PERIOD_FORMAT';
      else if (errorMsg.includes('month')) errorCode = 'INVALID_MONTH';
      else if (errorMsg.includes('year')) errorCode = 'INVALID_YEAR';
      return render.wantsHtml()
        ? render.error(errorMsg, 400)
        : errorResponse(errorMsg, 400, errorCode);
    }

    const timeZone = render.wantsHtml()
      ? await workspaceMetaService.getTimezone(auth.workspaceId)
      : undefined;
    const availablePeriods = timeZone ? getReportPeriods(timeZone) : null;
    if (availablePeriods && !isAvailableReportPeriod(period, range, availablePeriods)) {
      return render.error('The requested report period is unavailable.', 400);
    }

    // Validate currency
    if (
      currencyParam &&
      (!isValidCurrency(currencyParam) || !allowedCurrencies.includes(currencyParam))
    ) {
      const errorMsg = 'Invalid currency parameter for this workspace.';
      return render.wantsHtml()
        ? render.error(errorMsg, 400)
        : errorResponse(errorMsg, 400, 'INVALID_CURRENCY');
    }

    // Optional: filter by specific user (validate membership)
    const userId = url.searchParams.get('user_id') || undefined;
    if (userId) {
      const members = await workspaceService.getMembers(auth.workspaceId);
      const isMember = members.some((m) => m.id === userId);
      if (!isMember) {
        const errorMsg = 'Invalid user_id: not a member of this workspace.';
        return render.wantsHtml()
          ? render.error(errorMsg, 400)
          : errorResponse(errorMsg, 400, 'INVALID_USER_ID');
      }
    }

    // Fetch overview data
    const overviewData = await reportService.getOverviewReport(
      auth.workspaceId,
      period,
      range,
      currency,
      userId,
      render.wantsHtml()
    );

    const wantsWealth = render.wantsHtml() && (partial === 'all' || partial === 'wealth');
    const wealth = wantsWealth ? await loadOverviewWealth(auth.workspaceId, currency) : null;

    // Return HTML partials
    if (render.wantsHtml()) {
      const container = await AstroContainer.create();
      const parts: Record<string, string> = {};

      if (partial === 'all' || partial === 'summary') {
        const summaryHtml = await container.renderToString(OverviewSummaryCardsPartial, {
          props: {
            totalIncome: overviewData.totalIncome,
            totalExpenses: overviewData.totalExpenses,
            netSavings: overviewData.netSavings,
            currency,
          },
        });
        parts.summary = summaryHtml;
      }

      if (partial === 'all' || partial === 'charts') {
        const chartsHtml = await container.renderToString(OverviewChartsPartial, {
          props: {
            trendData: overviewData.trendData,
            currency,
            period,
            timeZone,
          },
        });
        parts.charts = chartsHtml;
      }

      if (partial === 'all' || partial === 'previews') {
        const previewsHtml = await container.renderToString(OverviewPreviewCardsPartial, {
          props: {
            incomePreview: overviewData.incomePreview,
            expensePreview: overviewData.expensePreview,
            currency,
            state: { range, period, currency },
          },
        });
        parts.previews = previewsHtml;
      }

      if (wantsWealth) {
        parts.wealth = await container.renderToString(OverviewWealthPartial, { props: { wealth } });
      }

      if (partial === 'selector' && availablePeriods) {
        const { monthlyPeriods, yearlyPeriods } = availablePeriods;
        const selectorHtml = await container.renderToString(ReportSelectorPartial, {
          props: {
            selectedRange: range,
            selectedPeriod: period || '',
            monthlyPeriods,
            yearlyPeriods,
          },
        });
        parts.selector = selectorHtml;
      }

      return render.html(renderPartials(parts));
    }

    // Default: JSON response
    return successResponse(overviewData);
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return render.wantsHtml()
        ? render.error('Unauthorized', 401)
        : errorResponse('Unauthorized', 401, 'UNAUTHORIZED');
    }
    logError('Error fetching overview report data', error);
    return render.wantsHtml()
      ? render.error('Failed to fetch overview report data', 500)
      : errorResponse('Failed to fetch overview report data', 500, 'INTERNAL_ERROR');
  }
};
