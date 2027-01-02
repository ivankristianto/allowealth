import type { APIRoute } from 'astro';
import { isWorkspaceAdmin } from '@/lib/auth/workspace-user';
import {
  check,
  isoTimestamp,
  forward,
  maxLength,
  minLength,
  object,
  optional,
  picklist,
  pipe,
  regex,
  string,
} from 'valibot';
import {
  accountService,
  accountCategoryService,
  scheduleService,
  timeDepositService,
} from '@/services';
import { faceValueFields } from '@/lib/accounts/bond-values';
import { ServiceError } from '@/services/service-errors';
import { depositTermsSchema } from '@/lib/contracts/time-deposit';
import {
  successResponse,
  errorResponse,
  validateBody,
  getWorkspaceUser,
  isValidationError,
} from '@/lib/api-utils';
import { logError } from '@/lib/utils';
import { ACCOUNT_TYPE_LABELS, type AccountType } from '@/lib/types/account';
import {
  ACCOUNT_TYPE_CATEGORY_MISMATCH,
  ACCOUNT_TYPE_CATEGORY_MISMATCH_MESSAGE,
  DEFAULT_CATEGORY_NAME_BY_TYPE,
  resolveAccountTypeForCategory,
} from '@/lib/constants/account-categories';
import { getCacheManager, CacheTags } from '@/lib/cache';
import { AVAILABLE_CURRENCIES, isValidCurrency } from '@/lib/constants/currency';
import {
  CARD_TERMS_PAIR_MESSAGE,
  cardTermsEntries,
  hasCardTermsPair,
} from '@/lib/validation/card-terms';
import {
  HTML_RENDER_REQUEST_REQUIRED_MESSAGE,
  createRenderHelper,
  isRejectedHtmlRenderRequest,
} from '@/lib/api/renderResponse';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { renderPartials } from '@/lib/islands/partials';
import { loadAccountsView } from '@/services/accounts-view.service';
import type { PerfCollector } from '@/lib/perf';
import AccountNoticePartial from '@/components/partials/AccountNoticePartial.astro';
import AccountSummaryPartial from '@/components/partials/AccountSummaryPartial.astro';
import AccountChecksPartial from '@/components/partials/AccountChecksPartial.astro';
import AccountListPartial from '@/components/partials/AccountListPartial.astro';
import AccountReconciliationPartial from '@/components/partials/AccountReconciliationPartial.astro';
import AccountPageActions from '@/components/molecules/AccountPageActions.astro';

// Valid account types derived from the canonical source of truth
const VALID_ACCOUNT_TYPES = Object.keys(ACCOUNT_TYPE_LABELS) as [AccountType, ...AccountType[]];

// Validation schemas using the shared account types
const createAccountSchema = pipe(
  object({
    name: pipe(string(), minLength(1), maxLength(255)),
    categoryId: optional(pipe(string(), minLength(1))),
    type: optional(picklist(VALID_ACCOUNT_TYPES)),
    balance: pipe(string(), regex(/^\d+(\.\d{1,2})?$/, 'Balance must be a valid number')),
    currency: picklist(AVAILABLE_CURRENCIES),
    // When the opening balance was true, for accounts recorded after the fact.
    opened_at: optional(pipe(string(), isoTimestamp('Invalid datetime format'))),
    deposit_terms: optional(depositTermsSchema),
    ...cardTermsEntries,
  }),
  forward(
    check((data) => Boolean(data.categoryId || data.type), 'Category or type is required'),
    ['categoryId'] as const
  ),
  forward(
    check((data) => hasCardTermsPair(data), CARD_TERMS_PAIR_MESSAGE),
    ['dueDay'] as const
  )
);

/** The accounts page's regions for the month and owner in the query, as the page renders them. */
async function renderAccountsPartials(
  url: URL,
  auth: { workspaceId: string; userId: string },
  perf?: PerfCollector
): Promise<string> {
  // The island group sends its own `currency`; the page's currency filter travels as `account_currency`
  const query = new URLSearchParams(url.searchParams);
  query.delete('currency');
  query.delete('account_currency');
  for (const currency of url.searchParams.getAll('account_currency')) {
    query.append('currency', currency);
  }

  const view = await loadAccountsView({
    workspaceId: auth.workspaceId,
    userId: auth.userId,
    query,
    perf,
  });
  const container = await AstroContainer.create();
  const [notice, summary, checks, list, reconciliation, actions] = await Promise.all([
    container.renderToString(AccountNoticePartial, {
      props: {
        isCurrentMonth: view.isCurrentMonth,
        periodLabel: view.periodLabel,
        currentMonthHref: view.currentMonthHref,
        isPersonalView: view.isPersonalView,
        allAccountsHref: view.allAccountsHref,
      },
    }),
    container.renderToString(AccountSummaryPartial, {
      props: {
        accountTotals: view.accountTotalsByCurrency,
        debtTotals: view.debtTotalsByCurrency,
      },
    }),
    container.renderToString(AccountChecksPartial, {
      props: { checks: view.checks, accountsQuery: view.accountsQuery },
    }),
    container.renderToString(AccountListPartial, {
      props: {
        groups: view.sortedGroups,
        currencies: view.currencies,
        ownerNames: view.ownerNames,
        todayIso: view.todayIso,
        timeZone: view.timeZone,
        readOnly: !view.isCurrentMonth,
        hasActiveFilters: view.hasActiveFilters,
        clearFiltersHref: view.clearFiltersHref,
        defaultCategoryId: view.defaultCategoryId,
        checks: view.checks,
        payBills: view.payBills,
        depositTerms: view.depositTerms,
        monthEnds: view.monthEnds,
        bondTerms: view.bondTerms,
        accountsQuery: view.accountsQuery,
      },
    }),
    container.renderToString(AccountReconciliationPartial, {
      props: {
        reconciliation: view.reconciliation,
        periodLabel: view.periodLabel,
        periodStart: view.periodStart,
        periodEnd: view.periodEnd,
      },
    }),
    container.renderToString(AccountPageActions, {
      props: {
        defaultCategoryId: view.defaultCategoryId,
        closedCount: view.closedCount,
        readOnly: !view.isCurrentMonth,
        accountsQuery: view.accountsQuery,
      },
    }),
  ]);
  return renderPartials({ notice, summary, checks, list, reconciliation, actions });
}

/**
 * GET /api/accounts
 * List all accounts for the user
 */
export const GET: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const perf = context.locals.perf;
    const { url } = context;

    // The accounts page's island group: same query as the page, partials back
    const render = createRenderHelper(url, context.request);
    if (isRejectedHtmlRenderRequest(url, context.request)) {
      return render.error(HTML_RENDER_REQUEST_REQUIRED_MESSAGE, 403);
    }
    if (render.wantsHtml()) {
      // The page regions carry transaction totals and member names, beyond `accounts:read`;
      // they are for the signed-in page, never for an app password
      if (context.locals.appPassword) {
        return render.error('HTML partials need a browser session', 403);
      }
      return render.html(await renderAccountsPartials(url, auth, perf));
    }

    const type = url.searchParams.get('type');
    const categoryId = url.searchParams.get('categoryId');
    const currency = url.searchParams.get('currency');
    const owner = url.searchParams.get('owner');

    const filters: any = {};
    if (type && VALID_ACCOUNT_TYPES.includes(type as AccountType)) {
      filters.type = type;
    }
    if (categoryId) {
      filters.category_id = categoryId;
    }
    if (currency && isValidCurrency(currency)) {
      filters.currency = currency;
    }
    if (owner) {
      if (owner !== auth.userId && !isWorkspaceAdmin(auth)) {
        return errorResponse(
          'Only admins can filter accounts by another owner',
          403,
          'INSUFFICIENT_PERMISSIONS'
        );
      }
      filters.owner_user_id = owner;
    }

    const [accounts, bondTerms] = await Promise.all([
      accountService.findAll(auth.workspaceId, filters, perf),
      scheduleService.bondTerms(auth.workspaceId, perf),
    ]);

    return successResponse(
      accounts.map((account) => ({
        ...account,
        ...faceValueFields(account.type, bondTerms.get(account.id)),
      }))
    );
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return errorResponse('Unauthorized', 401);
    }
    logError('Error fetching accounts', error);
    return errorResponse('Failed to fetch accounts', 500);
  }
};

/**
 * POST /api/accounts
 * Create a new account
 */
export const POST: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);

    const validation = await validateBody(context.request, createAccountSchema);

    if (isValidationError(validation)) {
      return errorResponse('Validation failed', 400, 'VALIDATION_ERROR', validation.error.issues);
    }

    let resolvedType = validation.data.type;
    let resolvedCategoryId: string | null = null;

    if (validation.data.categoryId) {
      const category = await accountCategoryService.findById(
        validation.data.categoryId,
        auth.workspaceId
      );
      if (!category) {
        return errorResponse('Category not found', 404);
      }
      const type = resolveAccountTypeForCategory(category, validation.data.type);
      if (!type) {
        return errorResponse(
          ACCOUNT_TYPE_CATEGORY_MISMATCH_MESSAGE,
          400,
          ACCOUNT_TYPE_CATEGORY_MISMATCH
        );
      }
      resolvedCategoryId = category.id;
      resolvedType = type;
    } else if (validation.data.type) {
      const categoryName = DEFAULT_CATEGORY_NAME_BY_TYPE.get(validation.data.type);
      if (categoryName) {
        const category = await accountCategoryService.findByName(categoryName, auth.workspaceId);
        resolvedCategoryId = category?.id || null;
      }
    }

    if (!resolvedType) {
      return errorResponse('Account type is required', 400);
    }

    const depositTerms = validation.data.deposit_terms;
    if (depositTerms && resolvedType !== 'time_deposit') {
      return errorResponse('Deposit terms belong to a time deposit', 400, 'VALIDATION_ERROR');
    }

    const input = {
      workspace_id: auth.workspaceId,
      created_by_user_id: auth.userId,
      name: validation.data.name,
      type: resolvedType,
      category_id: resolvedCategoryId,
      balance: validation.data.balance,
      currency: validation.data.currency,
      opened_at: validation.data.opened_at ? new Date(validation.data.opened_at) : undefined,
      statement_day: validation.data.statementDay,
      due_day: validation.data.dueDay,
    };
    const account = depositTerms
      ? await timeDepositService.create(input, depositTerms)
      : await accountService.create(input);

    // Invalidate layout cache since accounts changed (best-effort)
    try {
      const cache = getCacheManager();
      await cache.invalidateByTags([CacheTags.workspace(auth.workspaceId)]);
    } catch (cacheError) {
      logError(
        `Failed to invalidate cache after account create [workspaceId=${auth.workspaceId}, accountId=${account.id}]`,
        cacheError
      );
    }

    return successResponse(account, 201);
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return errorResponse('Unauthorized', 401);
    }
    if (error instanceof ServiceError) {
      return errorResponse(error.message, error.statusCode, error.code);
    }
    logError('Error creating account', error);
    return errorResponse('Failed to create account', 500);
  }
};
