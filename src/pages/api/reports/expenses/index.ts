import type { APIRoute } from 'astro';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { reportService, budgetService, workspaceMetaService, workspaceService } from '@/services';
import { successResponse, errorResponse, getWorkspaceUser } from '@/lib/api-utils';
import { logError } from '@/lib/utils';
import { getDatePartsInTimeZone } from '@/lib/utils/date';
import {
  HTML_RENDER_REQUEST_REQUIRED_MESSAGE,
  createRenderHelper,
  isRejectedHtmlRenderRequest,
} from '@/lib/api/renderResponse';
import { safeParseDecimal } from '@/lib/utils/decimal';
import { validatePeriod } from '@/lib/utils/period-validation';
import { getReportPeriods, isAvailableReportPeriod } from '@/lib/reporting/report-view';
import { isValidCurrency } from '@/lib/constants/currency';
import { calculateAllocationDistribution } from '@/lib/utils/budget';

import BudgetSummaryPartial from '@/components/partials/BudgetSummaryPartial.astro';
import ReportChartsPartial from '@/components/partials/ReportChartsPartial.astro';
import CategoryTablePartial from '@/components/partials/CategoryTablePartial.astro';
import MemberSpendingTablePartial from '@/components/partials/MemberSpendingTablePartial.astro';
import ReportSelectorPartial from '@/components/partials/ReportSelectorPartial.astro';
import { renderPartials } from '@/lib/islands/partials';

/**
 * GET /api/reports/expenses
 * Expense detail report — summary, charts, category table, member spending.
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
    const VALID_PARTIALS = ['summary', 'charts', 'table', 'members', 'selector', 'all'] as const;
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

    // Optional: validate user_id membership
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

    // Fetch expense report data
    const expenseData = await reportService.getExpenseReport(
      auth.workspaceId,
      period,
      range,
      currency,
      userId
    );

    let budgetMonth: Date | undefined;
    let totalAllocated = 0;
    let totalSpent = 0;
    let budgetDistribution: ReturnType<typeof calculateAllocationDistribution> = [];
    let totalCategories = 0;
    let overBudgetCount = 0;
    let criticalCount = 0;

    try {
      const [yearPart, monthPart] = period.split('-');
      const year = parseInt(yearPart, 10);
      const month =
        range === 'monthly'
          ? parseInt(monthPart, 10)
          : getDatePartsInTimeZone(
              timeZone ?? (await workspaceMetaService.getTimezone(auth.workspaceId))
            ).month;
      const budgetData = await budgetService.getMonthlyOverview(
        auth.workspaceId,
        year,
        month,
        currency
      );
      budgetMonth = new Date(year, month - 1, 1);
      totalAllocated = parseFloat(budgetData.total_budget || '0');
      totalSpent = parseFloat(budgetData.total_spent || '0');
      totalCategories = budgetData.categories.length;
      overBudgetCount = budgetData.categories.filter(
        (category) => category.status === 'exceeded'
      ).length;
      criticalCount = budgetData.categories.filter(
        (category) => category.percentage_used >= 150
      ).length;
      budgetDistribution = calculateAllocationDistribution(
        budgetData.categories.map((category) => ({
          name: category.category_name,
          budget_amount: category.budget_amount,
          spent_amount: category.spent_amount,
        }))
      );
    } catch {
      // Non-critical
    }

    if (render.wantsHtml()) {
      const container = await AstroContainer.create();
      const parts: Record<string, string> = {};

      if (partial === 'all' || partial === 'summary') {
        const summaryHtml = await container.renderToString(BudgetSummaryPartial, {
          props: {
            totalAllocated,
            totalSpent,
            distribution: budgetDistribution,
            currency,
            totalCategories,
            overBudgetCount,
            criticalCount,
            budgetMonth,
            yearlySpending: range === 'yearly' ? expenseData.totalExpenses : undefined,
          },
        });
        parts.summary = summaryHtml;
      }

      if (partial === 'all' || partial === 'charts') {
        const expenseByCategory = expenseData.expenseByCategory.map((cat) => ({
          name: cat.name,
          value: safeParseDecimal(cat.value),
        }));
        const trendData = expenseData.trendData.map((trend) => ({
          name: trend.name,
          income: safeParseDecimal(trend.income),
          expenses: safeParseDecimal(trend.expenses),
        }));
        const recurringBreakdownData = expenseData.recurringBreakdown
          ? {
              recurringTotal: safeParseDecimal(expenseData.recurringBreakdown.recurringTotal),
              oneTimeTotal: safeParseDecimal(expenseData.recurringBreakdown.oneTimeTotal),
            }
          : undefined;

        const chartsHtml = await container.renderToString(ReportChartsPartial, {
          props: {
            expenseByCategory,
            trendData,
            recurringBreakdown: recurringBreakdownData,
            currency,
            resourceAllocationSubtitle: range === 'monthly' ? 'EXPENSE MIX' : 'YEARLY EXPENSE MIX',
            financialVelocitySubtitle: range === 'monthly' ? 'LAST 3 MONTHS' : 'MONTHLY BREAKDOWN',
            hideFinancialVelocity: true,
          },
        });
        parts.charts = chartsHtml;
      }

      if (partial === 'all' || partial === 'table') {
        const categories = expenseData.categoryIntelligence.map((cat) => ({
          id: cat.id,
          name: cat.name,
          spent: safeParseDecimal(cat.spent),
          budgetLimit: cat.budgetLimit ? safeParseDecimal(cat.budgetLimit) : null,
          icon: cat.icon,
          color: cat.color,
        }));
        const tableHtml = await container.renderToString(CategoryTablePartial, {
          props: {
            categories,
            subtitle: 'SORTED BY AMOUNT SPENT',
            range,
            currency,
          },
        });
        parts.table = tableHtml;
      }

      if (partial === 'all' || partial === 'members') {
        const memberTotals = expenseData.memberSummary.reduce(
          (acc, row) => ({
            income: acc.income + (safeParseDecimal(row.totalIncome) || 0),
            expenses: acc.expenses + (safeParseDecimal(row.totalExpenses) || 0),
            count: acc.count + row.transactionCount,
          }),
          { income: 0, expenses: 0, count: 0 }
        );
        const membersHtml = await container.renderToString(MemberSpendingTablePartial, {
          props: {
            members: expenseData.memberSummary,
            totals: memberTotals,
            currency,
            range,
            period,
          },
        });
        parts.members = membersHtml;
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
    return successResponse(expenseData);
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return render.wantsHtml()
        ? render.error('Unauthorized', 401)
        : errorResponse('Unauthorized', 401, 'UNAUTHORIZED');
    }
    logError('Error fetching expense report data', error);
    return render.wantsHtml()
      ? render.error('Failed to fetch expense report data', 500)
      : errorResponse('Failed to fetch expense report data', 500, 'INTERNAL_ERROR');
  }
};
