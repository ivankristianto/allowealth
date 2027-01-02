import type { APIRoute } from 'astro';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { object } from 'valibot';
import ScheduleTermsModal from '@/components/organisms/ScheduleTermsModal.astro';
import { getWorkspaceUser, isValidationError, validateQuery } from '@/lib/api-utils';
import {
  HTML_RENDER_REQUEST_REQUIRED_MESSAGE,
  createRenderHelper,
  isRejectedHtmlRenderRequest,
} from '@/lib/api/renderResponse';
import type { Currency } from '@/lib/constants/currency';
import { idSchema } from '@/lib/contracts/schedule';
import { logError } from '@/lib/logger';
import { groupPayoutAccounts } from '@/lib/schedule/payout-accounts';
import { holdingTermsJson } from '@/lib/schedule/view';
import { ServiceError, accountService, scheduleService } from '@/services';

const querySchema = object({ account_id: idSchema('account') });

export const GET: APIRoute = async (context) => {
  const render = createRenderHelper(context.url, context.request);
  if (!render.wantsHtml() || isRejectedHtmlRenderRequest(context.url, context.request)) {
    return render.error(HTML_RENDER_REQUEST_REQUIRED_MESSAGE, 403);
  }

  try {
    const { workspaceId } = getWorkspaceUser(context);
    const query = validateQuery(context.url, querySchema);
    if (isValidationError(query)) return render.error('Invalid account', 400);
    const accountId = query.data.account_id;

    const [accounts, { schedule }, year, bondTerms] = await Promise.all([
      accountService.findAll(workspaceId),
      scheduleService.getDetail(workspaceId, accountId),
      scheduleService.getYear(workspaceId),
      scheduleService.bondTerms(workspaceId),
    ]);
    const account = accounts.find((entry) => entry.id === accountId);
    if (!account) return render.error('Account not found', 404);

    const currency = account.currency as Currency;
    const shownThisYear = year.holdings.find((entry) => entry.account_id === accountId);
    const holding = schedule && {
      payout_account_name: null,
      payout_suggestion: null,
      ...shownThisYear,
      ...schedule,
      name: account.name,
      currency,
      money_moved_since: bondTerms.get(accountId)?.money_moved_since ?? false,
    };
    const termsJson = holding
      ? holdingTermsJson(holding, `Bond details: ${account.name}`)
      : JSON.stringify({
          account_id: accountId,
          name: account.name,
          currency,
          heading: `Bond details: ${account.name}`,
        });

    const container = await AstroContainer.create();
    return render.html(
      await container.renderToString(ScheduleTermsModal, {
        props: {
          accounts: [],
          payoutGroups: groupPayoutAccounts(
            accounts,
            holding ? [...year.holdings, holding] : year.holdings,
            year.owners
          ),
          termsJson,
          saveLabel: 'Save Bond Details',
        },
      })
    );
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return render.error('Unauthorized', 401);
    }
    if (error instanceof ServiceError) return render.error(error.message, error.statusCode);
    logError('Failed to render the bond details form', error);
    return render.error('Failed to load the bond details', 500);
  }
};
