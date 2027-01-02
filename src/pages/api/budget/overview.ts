import type { APIRoute } from 'astro';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { budgetService, workspaceMetaService } from '@/services';
import { successResponse, errorResponse, getWorkspaceUser } from '@/lib/api-utils';
import { logError } from '@/lib/utils';
import {
  HTML_RENDER_REQUEST_REQUIRED_MESSAGE,
  createRenderHelper,
  isRejectedHtmlRenderRequest,
} from '@/lib/api/renderResponse';
import { getBudgetAdvice } from '@/lib/budget/ledger';
import { getCopyBudgetAvailability } from '@/lib/utils/budget-copy';
import { getMonthName } from '@/lib/utils/date';
import { isValidCurrency } from '@/lib/constants/currency';

// Import partial components for HTML rendering
import BudgetLedgerSummary from '@/components/partials/BudgetLedgerSummary.astro';
import BudgetAllocationMix from '@/components/partials/BudgetAllocationMix.astro';
import BudgetAdviceBannerPartial from '@/components/partials/BudgetAdviceBannerPartial.astro';
import BudgetCopyActionPartial from '@/components/partials/BudgetCopyActionPartial.astro';
import BudgetTable from '@/components/organisms/BudgetTable.astro';
import { renderPartials } from '@/lib/islands/partials';

/**
 * GET /api/budget/overview
 * Get budget overview for a specific month
 * Query params:
 *   - year: number (optional, defaults to current year)
 *   - month: number (optional, defaults to current month)
 *   - currency: Currency (optional, defaults to 'IDR')
 *   - _render: 'html' | 'json' (optional, defaults to 'json')
 *   - _partial: 'summary' | 'allocation' | 'table' | 'advice' | 'all' (optional, defaults to 'all')
 * Note: summary responses also include copy-action HTML for action bar sync.
 */
export const GET: APIRoute = async (context) => {
  const { url } = context;
  const render = createRenderHelper(url, context.request);
  if (isRejectedHtmlRenderRequest(url, context.request)) {
    return render.error(HTML_RENDER_REQUEST_REQUIRED_MESSAGE, 403);
  }

  try {
    const auth = getWorkspaceUser(context);
    const perf = context.locals.perf;

    const yearParam = url.searchParams.get('year');
    const monthParam = url.searchParams.get('month');
    const currency = url.searchParams.get('currency') as Currency | null;
    const partial = url.searchParams.get('_partial') || 'all';

    // Default to current month if not specified
    const today = await workspaceMetaService.getWorkspaceDateParts(auth.workspaceId);
    const year = yearParam ? parseInt(yearParam, 10) : today.year;
    const month = monthParam ? parseInt(monthParam, 10) : today.month;
    const workspaceCurrencyConfig = await workspaceMetaService.getWorkspaceCurrencies(
      auth.workspaceId
    );
    const allowedCurrencies = [
      workspaceCurrencyConfig.primary,
      ...(workspaceCurrencyConfig.secondary ? [workspaceCurrencyConfig.secondary] : []),
    ];
    const selectedCurrency =
      currency && isValidCurrency(currency) && allowedCurrencies.includes(currency)
        ? currency
        : workspaceCurrencyConfig.primary;

    // Validate inputs
    if (isNaN(year) || year < 2000 || year > 2100) {
      return render.wantsHtml()
        ? render.error('Invalid year parameter', 400)
        : errorResponse('Invalid year parameter', 400);
    }

    if (isNaN(month) || month < 1 || month > 12) {
      return render.wantsHtml()
        ? render.error('Invalid month parameter', 400)
        : errorResponse('Invalid month parameter', 400);
    }

    if (currency && (!isValidCurrency(currency) || !allowedCurrencies.includes(currency))) {
      return render.wantsHtml()
        ? render.error('Invalid currency parameter', 400)
        : errorResponse('Invalid currency parameter', 400);
    }

    // Fetch budget data
    const budgetData = await budgetService.getMonthlyOverview(
      auth.workspaceId,
      year,
      month,
      selectedCurrency,
      perf
    );

    if (render.wantsHtml()) {
      const container = await AstroContainer.create();
      const parts: Record<string, string> = {};

      if (partial === 'all' || partial === 'summary') {
        const budgetCount =
          budgetData.categories.filter((category) => Number(category.budget_amount) > 0).length ||
          0;
        const nextMonthDate = new Date(year, month, 1);
        const nextMonthYear = nextMonthDate.getFullYear();
        const nextMonth = nextMonthDate.getMonth() + 1;
        const hasNextMonthBudgets = await budgetService.hasBudgetsForMonth(
          auth.workspaceId,
          nextMonthYear,
          nextMonth,
          selectedCurrency
        );
        const copyBudgetAvailability = getCopyBudgetAvailability({
          sourceBudgetCount: budgetCount,
          hasNextMonthBudgets,
        });
        const nextMonthDisplay = `${getMonthName(nextMonth)} ${nextMonthYear}`;
        const copyActionTooltip =
          copyBudgetAvailability.disabledReason === 'target-month-has-budgets'
            ? `Budgets already exist for ${nextMonthDisplay}`
            : '';

        parts.summary = await container.renderToString(BudgetLedgerSummary, {
          props: { budget: budgetData, currency: selectedCurrency },
        });

        const copyActionHtml = await container.renderToString(BudgetCopyActionPartial, {
          props: {
            showCopyAction: copyBudgetAvailability.isVisible,
            disableCopyAction: copyBudgetAvailability.isDisabled,
            copyActionTooltip,
          },
        });
        parts['copy-action'] = copyActionHtml;
      }

      if (partial === 'all' || partial === 'allocation') {
        parts.allocation = await container.renderToString(BudgetAllocationMix, {
          props: { budget: budgetData, currency: selectedCurrency },
        });
      }

      // The former selector is an alias for the ledger fragment only.
      const includeTable = partial === 'all' || partial === 'table' || partial === 'cards';
      if (includeTable) {
        const pastSpending = await budgetService.getPastSpending(
          auth.workspaceId,
          year,
          month,
          selectedCurrency,
          perf
        );
        parts.table = await container.renderToString(BudgetTable, {
          props: {
            budgets: budgetData.categories,
            pastSpending,
            currency: selectedCurrency,
            month,
            year,
          },
        });
      }

      if (partial === 'all' || partial === 'advice') {
        const adviceData = getBudgetAdvice(budgetData.categories, selectedCurrency);

        const adviceHtml = await container.renderToString(BudgetAdviceBannerPartial, {
          props: { adviceData, period: `${year}-${String(month).padStart(2, '0')}` },
        });
        parts.advice = adviceHtml;
      }

      // Include category-budget ID mapping so client can update
      // data-expense-categories after DOM injection (needed for inline editing)
      if (includeTable) {
        const categoryBudgetMeta = budgetData.categories.map((cat) => ({
          id: cat.category_id,
          budget_id: cat.budget_id,
          budget_amount: cat.budget_amount,
        }));
        parts.meta = JSON.stringify(categoryBudgetMeta);
      }

      return render.html(renderPartials(parts));
    }

    return successResponse(budgetData);
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return render.wantsHtml()
        ? render.error('Unauthorized', 401)
        : errorResponse('Unauthorized', 401);
    }
    logError('Error fetching budget overview', error);
    return render.wantsHtml()
      ? render.error('Failed to fetch budget overview', 500)
      : errorResponse('Failed to fetch budget overview', 500);
  }
};
