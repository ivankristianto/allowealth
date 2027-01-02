import type { APIRoute } from 'astro';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import ScheduleCellEditorPartial from '@/components/partials/ScheduleCellEditorPartial.astro';
import { getWorkspaceUser, isValidationError, validateQuery } from '@/lib/api-utils';
import {
  HTML_RENDER_REQUEST_REQUIRED_MESSAGE,
  createRenderHelper,
  isRejectedHtmlRenderRequest,
} from '@/lib/api/renderResponse';
import { receiptCandidatesQuerySchema } from '@/lib/contracts/schedule';
import { addMonths } from '@/lib/finance/months';
import { logError } from '@/lib/logger';
import { ServiceError, scheduleService } from '@/services';

/** GET /api/schedule/cell?account_id=&month=&_render=html: the editor for one month of one holding. */
export const GET: APIRoute = async (context) => {
  const render = createRenderHelper(context.url, context.request);
  if (!render.wantsHtml() || isRejectedHtmlRenderRequest(context.url, context.request)) {
    return render.error(HTML_RENDER_REQUEST_REQUIRED_MESSAGE, 403);
  }

  try {
    const auth = getWorkspaceUser(context);
    const query = validateQuery(context.url, receiptCandidatesQuerySchema);
    if (isValidationError(query)) return render.error('Invalid account or month', 400);
    const { account_id: accountId, month } = query.data;

    const year = await scheduleService.getYear(auth.workspaceId, {
      year: Number(month.slice(0, 4)),
    });
    const holding = year.holdings.find((entry) => entry.account_id === accountId);
    if (!holding) return render.error('This account has no schedule', 404);
    const closed = year.months.find((entry) => entry.month === month)?.closed ?? false;
    const cell = holding.cells.find((entry) => entry.month === month);
    const listsPayments = closed || (cell?.unmatched_receipts ?? 0) > 0;
    const payments =
      listsPayments || cell?.basis === 'received'
        ? await scheduleService.listReceiptCandidates(auth.workspaceId, accountId, month)
        : [];
    const counting = payments.filter((entry) => entry.linked && entry.issue === null);
    const landedIn = [...new Set(counting.map((entry) => entry.landing_account))];

    // Only last month and this month can be recorded, here as on Recurring
    const recordable = month === year.current_month || month === addMonths(year.current_month, -1);
    const open = recordable
      ? await scheduleService.listOpenPayments(auth.workspaceId, { accountId })
      : null;
    const payment =
      open?.payments.find((entry) => entry.month === month && entry.recordable) ?? null;
    const choices = payment ? await scheduleService.paymentFormChoices(auth.workspaceId) : null;

    const container = await AstroContainer.create();
    return render.html(
      await container.renderToString(ScheduleCellEditorPartial, {
        props: {
          holding,
          month,
          closed,
          candidates: listsPayments ? payments : [],
          landedIn,
          primary: year.currency,
          today: year.today,
          payment,
          choices,
        },
      })
    );
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return render.error('Unauthorized', 401);
    }
    if (error instanceof ServiceError) return render.error(error.message, error.statusCode);
    logError('Failed to render schedule cell', error);
    return render.error('Failed to load this month', 500);
  }
};
