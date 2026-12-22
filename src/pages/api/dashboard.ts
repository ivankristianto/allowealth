import type { APIRoute } from 'astro';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import RecentTransactionsList from '@/components/molecules/RecentTransactionsList.astro';
import AccountsWidget from '@/components/organisms/AccountsWidget.astro';
import RecurringBillsWidget from '@/components/organisms/RecurringBillsWidget.astro';
import DashboardSummaryPartial from '@/components/partials/DashboardSummaryPartial.astro';
import {
  HTML_RENDER_REQUEST_REQUIRED_MESSAGE,
  createRenderHelper,
  isRejectedHtmlRenderRequest,
} from '@/lib/api/renderResponse';
import { errorResponse, getWorkspaceUser } from '@/lib/api-utils';
import { renderPartials } from '@/lib/islands/partials';
import { logError } from '@/lib/utils';
import { loadDashboardView } from '@/services/dashboard-view.service';

export const GET: APIRoute = async (context) => {
  const { url, locals } = context;
  const render = createRenderHelper(url, context.request);
  if (isRejectedHtmlRenderRequest(url, context.request)) {
    return render.error(HTML_RENDER_REQUEST_REQUIRED_MESSAGE, 403);
  }
  if (!render.wantsHtml()) {
    return errorResponse('This route only serves HTML partials (_render=html)', 400);
  }

  try {
    const { workspaceId } = getWorkspaceUser(context);
    const view = await loadDashboardView({
      workspaceId,
      requestedCurrency: url.searchParams.get('currency'),
      perf: locals.perf,
    });
    const container = await AstroContainer.create();
    const [summary, transactions, accounts, bills] = await Promise.all([
      container.renderToString(DashboardSummaryPartial, { props: view.summary }),
      container.renderToString(RecentTransactionsList, { props: view.transactions }),
      container.renderToString(AccountsWidget, { props: view.accounts }),
      container.renderToString(RecurringBillsWidget, {
        props: { className: 'border border-edge' },
        locals: { user: locals.user, perf: locals.perf },
      }),
    ]);
    return render.html(renderPartials({ summary, transactions, accounts, bills }));
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return render.error('Unauthorized', 401);
    }
    logError('Error loading dashboard', error);
    return render.error('Failed to load dashboard', 500);
  }
};
