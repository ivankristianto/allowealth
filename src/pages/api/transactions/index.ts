import type { APIRoute } from 'astro';
import { safeParse } from 'valibot';
import { isWorkspaceAdmin } from '@/lib/auth/workspace-user';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import {
  accountService,
  categoryService,
  transactionService,
  workspaceMetaService,
  workspaceService,
} from '@/services';
import { ServiceError } from '@/services/service-errors';
import {
  successResponse,
  errorResponse,
  validateBody,
  getWorkspaceUser,
  getPaginationParams,
  isValidDate,
  isValidationError,
} from '@/lib/api-utils';
import { createTransactionAPISchema } from '@/lib/validation';
import { idempotencyKeySchema } from '@/lib/validation/transactions';
import { logError, transformTransaction, formatMonthKey } from '@/lib/utils';
import { getCurrentDateISO, getCurrentMonthKey } from '@/lib/utils/date';
import {
  HTML_RENDER_REQUEST_REQUIRED_MESSAGE,
  createRenderHelper,
  isRejectedHtmlRenderRequest,
} from '@/lib/api/renderResponse';

// Import partial components for HTML rendering
import TransactionListPartial from '@/components/partials/TransactionListPartial.astro';
import { dailyTotalsByKey } from '@/lib/utils/transaction-grouping';
import TransactionSummaryPartial from '@/components/partials/TransactionSummaryPartial.astro';
import TransactionFilterChipsPartial from '@/components/partials/TransactionFilterChipsPartial.astro';
import {
  buildFilterChips,
  filtersOneAccount,
  matchingSummary,
  writeTransactionListParams,
} from '@/lib/utils/transaction-filter-chips';
import PaginationPartial from '@/components/partials/PaginationPartial.astro';
import { isValidCurrency } from '@/lib/constants/currency';
import { renderPartials } from '@/lib/islands/partials';

/**
 * GET /api/transactions
 * List all transactions with optional filters
 */
export const GET: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const perf = context.locals.perf;
    const { url } = context;
    const render = createRenderHelper(url, context.request);
    if (isRejectedHtmlRenderRequest(url, context.request)) {
      return render.error(HTML_RENDER_REQUEST_REQUIRED_MESSAGE, 403);
    }

    const { limit, offset } = getPaginationParams(url);
    const workspaceCurrencyConfig = await workspaceMetaService.getWorkspaceCurrencies(
      auth.workspaceId
    );
    const allowedCurrencies = [
      workspaceCurrencyConfig.primary,
      ...(workspaceCurrencyConfig.secondary ? [workspaceCurrencyConfig.secondary] : []),
    ];

    // Parse filter params
    const filters: any = {
      workspace_id: auth.workspaceId,
      limit,
      offset,
    };

    // Ledger mode: one account's rows, transfers in and out included
    const ledgerAccountId = url.searchParams.get('ledger_account_id') || undefined;
    const ledgerAccount = ledgerAccountId
      ? await accountService.findByIdIncludingClosed(ledgerAccountId, auth.workspaceId)
      : undefined;
    if (ledgerAccountId && !ledgerAccount) {
      return errorResponse('Account not found', 404);
    }
    if (ledgerAccountId) {
      filters.ledger_account_id = ledgerAccountId;
    }

    const type = url.searchParams.get('type');
    if (type && (type === 'expense' || type === 'income')) {
      filters.type = type;
    } else if (type === 'transfer' && ledgerAccountId) {
      filters.type = type;
    }

    const categoryId = url.searchParams.get('category_id');
    if (categoryId) {
      filters.category_id = categoryId;
    }

    // Handle multiple category IDs (comma-separated)
    const categoryIds = url.searchParams.get('category_ids');
    if (categoryIds) {
      filters.category_ids = categoryIds.split(',').filter(Boolean);
    }

    const accountId = url.searchParams.get('account_id');
    if (accountId) {
      filters.account_id = accountId;
    }

    const accountIds = url.searchParams.get('account_ids');
    if (accountIds) {
      filters.account_ids = accountIds.split(',').filter(Boolean);
    }

    const currency = url.searchParams.get('currency');
    if (currency) {
      if (!isValidCurrency(currency) || !allowedCurrencies.includes(currency)) {
        return errorResponse('Invalid currency parameter', 400);
      }
      filters.currency = currency;
    }

    const startDate = url.searchParams.get('start_date');
    if (startDate) {
      const parsedStartDate = new Date(startDate);
      if (!isValidDate(parsedStartDate)) {
        return errorResponse('Invalid start_date format', 400);
      }
      filters.start_date = parsedStartDate;
    }

    const endDate = url.searchParams.get('end_date');
    if (endDate) {
      const parsedEndDate = new Date(endDate);
      if (!isValidDate(parsedEndDate)) {
        return errorResponse('Invalid end_date format', 400);
      }
      filters.end_date = parsedEndDate;
    }

    const search = url.searchParams.get('search');
    if (search) {
      filters.search = search;
    }

    const userId = url.searchParams.get('user_id');
    if (userId && userId.trim() !== '') {
      filters.created_by_user_id = userId;
    }

    // Exclude soft-deleted transactions from main list to avoid inflating count
    filters.include_deleted = false;
    filters.include_history_flag = true;
    const rawTransactions = await transactionService.findAll(filters, perf);
    const total = await transactionService.count(filters, perf);

    const transactions = rawTransactions.map(transformTransaction);

    // JSON callers get the summary narrowed by account and member, as before
    let monthSummary = null;
    if (filters.start_date && filters.end_date && !render.wantsHtml()) {
      monthSummary = await transactionService.getMonthSummary({
        workspace_id: auth.workspaceId,
        created_by_user_id: filters.created_by_user_id,
        currency: filters.currency,
        account_id: filters.account_id,
        account_ids: filters.account_ids,
        include_deleted: false,
        start_date: filters.start_date,
        end_date: filters.end_date,
      });
    }

    if (render.wantsHtml()) {
      const container = await AstroContainer.create();

      // Get the requested partial (_partial param: list, summary, chips, pagination, or all)
      const partial = url.searchParams.get('_partial') || 'list';
      const page = Math.floor(offset / limit) + 1;
      const totalPages = Math.ceil(total / limit);

      // Get currency from user settings or default
      const requestedRenderCurrency = url.searchParams.get('_currency');
      const currencyParam =
        requestedRenderCurrency &&
        isValidCurrency(requestedRenderCurrency) &&
        allowedCurrencies.includes(requestedRenderCurrency)
          ? requestedRenderCurrency
          : (filters.currency ?? workspaceCurrencyConfig.primary);

      // Generate period label from date range
      let periodLabel = '';
      if (filters.start_date) {
        const monthKey = `${String(filters.start_date.getMonth() + 1).padStart(2, '0')}-${filters.start_date.getFullYear()}`;
        periodLabel = formatMonthKey(monthKey);
      }

      const parts: Record<string, string | undefined> = {};
      const activeFilters = {
        search: filters.search,
        category_ids: filters.category_ids,
        category_id: filters.category_id,
        account_ids: filters.account_ids,
        account_id: filters.account_id,
        user_id: filters.created_by_user_id,
      };

      if ((partial === 'all' || partial === 'summary') && filters.start_date && filters.end_date) {
        // The page's strip is the whole month; the list's matching line has the filtered total
        const wholeMonth = await transactionService.getMonthSummary({
          workspace_id: auth.workspaceId,
          currency: filters.currency,
          include_deleted: false,
          start_date: filters.start_date,
          end_date: filters.end_date,
        });
        parts.summary = await container.renderToString(TransactionSummaryPartial, {
          props: {
            monthlyIncome: wholeMonth.income,
            monthlyExpenses: wholeMonth.expenses,
            transactionCount: wholeMonth.transactionCount,
            periodLabel,
            currency: currencyParam,
          },
        });
      }

      if (partial === 'all' || partial === 'list') {
        const timeZone = await workspaceMetaService.getTimezone(auth.workspaceId);
        // Day totals only mean something for one type in one currency; a ledger is one account, so one currency
        let dailyTotals: ReturnType<typeof dailyTotalsByKey> | undefined;
        if (transactions.length > 0 && ledgerAccountId) {
          dailyTotals = dailyTotalsByKey(
            await transactionService.getLedgerDailyTotals(
              { ...filters, ledger_account_id: ledgerAccountId },
              perf
            )
          );
        } else if (transactions.length > 0 && filters.type && filters.currency) {
          dailyTotals = dailyTotalsByKey(await transactionService.getDailyTotals(filters, perf));
        }
        const matching = ledgerAccountId
          ? undefined
          : matchingSummary(activeFilters, total, dailyTotals);
        const listHtml = await container.renderToString(TransactionListPartial, {
          props: {
            transactions,
            showActions: true,
            currentMonth: getCurrentMonthKey(timeZone),
            todayIso: getCurrentDateISO(timeZone),
            dailyTotals,
            currency: filters.currency ?? ledgerAccount?.currency,
            type: filters.type,
            matching,
            showAccount: !ledgerAccountId && !filtersOneAccount(activeFilters),
            ledgerAccountId,
          },
        });
        parts.list = listHtml;
      }

      if (partial === 'all' || partial === 'chips') {
        const hasCategories = Boolean(filters.category_id || filters.category_ids?.length);
        const hasAccounts = Boolean(filters.account_id || filters.account_ids?.length);
        const [categories, accounts, members] = await Promise.all([
          hasCategories
            ? categoryService.findAll(auth.workspaceId, { is_active: true }, perf)
            : undefined,
          hasAccounts ? accountService.findAll(auth.workspaceId, undefined, perf) : undefined,
          filters.created_by_user_id ? workspaceService.getMembers(auth.workspaceId) : undefined,
        ]);
        const chips = buildFilterChips(activeFilters, {
          categories,
          accounts,
          members: members?.map((member) => ({
            id: member.id,
            name: member.name || member.email,
          })),
        });
        // Always sent, so a reload with no filters left clears the old chips
        parts.chips = await container.renderToString(TransactionFilterChipsPartial, {
          props: { chips },
        });
      }

      if (partial === 'all' || partial === 'pagination') {
        const pageUrl = new URL('/transactions', url);
        writeTransactionListParams(pageUrl.searchParams, {
          ...activeFilters,
          type: filters.type ?? 'expense',
          month: startDate ? `${startDate.slice(5, 7)}-${startDate.slice(0, 4)}` : '',
          page,
        });
        const paginationHtml = await container.renderToString(PaginationPartial, {
          request: new Request(pageUrl),
          props: {
            total,
            limit,
            offset,
            page,
            totalPages,
          },
        });
        parts.pagination = paginationHtml;
      }

      return render.html(renderPartials(parts));
    }

    return successResponse({
      transactions,
      pagination: {
        limit,
        offset,
        total,
      },
      ...(monthSummary && { summary: monthSummary }),
    });
  } catch (error) {
    const render = createRenderHelper(context.url, context.request);

    if (isRejectedHtmlRenderRequest(context.url, context.request)) {
      return render.error(HTML_RENDER_REQUEST_REQUIRED_MESSAGE, 403);
    }

    if (error instanceof Error && error.message === 'Unauthorized') {
      return render.wantsHtml()
        ? render.error('Unauthorized', 401)
        : errorResponse('Unauthorized', 401);
    }
    logError('Error fetching transactions', error);
    return render.wantsHtml()
      ? render.error('Failed to fetch transactions', 500)
      : errorResponse('Failed to fetch transactions', 500);
  }
};

/**
 * POST /api/transactions
 * Create a new transaction
 */
export const POST: APIRoute = async (context) => {
  try {
    const auth = getWorkspaceUser(context);
    const { request } = context;

    // Validate Content-Type header
    const contentType = request.headers.get('content-type');
    if (!contentType || !contentType.includes('application/json')) {
      return errorResponse('Content-Type must be application/json', 415, 'UNSUPPORTED_MEDIA_TYPE');
    }

    const idempotencyKey = request.headers.get('idempotency-key');
    if (idempotencyKey !== null) {
      const keyValidation = safeParse(idempotencyKeySchema, idempotencyKey);
      if (!keyValidation.success) {
        return errorResponse(keyValidation.issues[0].message, 400, 'INVALID_IDEMPOTENCY_KEY');
      }
    }

    const validation = await validateBody(request, createTransactionAPISchema);

    if (isValidationError(validation)) {
      return errorResponse('Validation failed', 400, 'VALIDATION_ERROR', validation.error.issues);
    }

    // Convert date string (YYYY-MM-DD) to Date object
    // The validation ensures the string is in the correct format
    const transactionDate = new Date(validation.data.transaction_date + 'T00:00:00.000Z');

    let createdByUserId = auth.userId;
    const requestedCreatorId = validation.data.created_by_user_id;
    if (requestedCreatorId && requestedCreatorId !== auth.userId) {
      if (!isWorkspaceAdmin(auth)) {
        return errorResponse(
          'Only workspace admins can attribute transactions to another member',
          403,
          'ADMIN_REQUIRED'
        );
      }
      const appPassword = context.locals.appPassword;
      if (appPassword && !appPassword.permissions.includes('transactions:attribute')) {
        return errorResponse(
          'This app password does not have the transactions:attribute permission',
          403,
          'APP_PASSWORD_PERMISSION_MISSING',
          { permission: 'transactions:attribute' }
        );
      }
      const members = await workspaceService.getMembers(auth.workspaceId);
      if (!members.some((member) => member.id === requestedCreatorId)) {
        return errorResponse('Target user is not a member of this workspace', 403, 'FORBIDDEN');
      }
      createdByUserId = requestedCreatorId;
    }

    const rawTransaction = await transactionService.create(
      {
        workspace_id: auth.workspaceId,
        created_by_user_id: createdByUserId,
        type: validation.data.type,
        amount: validation.data.amount,
        currency: validation.data.currency,
        category_id: validation.data.category_id,
        account_id: validation.data.account_id,
        to_account_id: validation.data.to_account_id,
        transaction_date: transactionDate,
        description: validation.data.description,
      },
      idempotencyKey === null ? {} : { retry: { key: idempotencyKey, userId: auth.userId } }
    );

    return successResponse(transformTransaction(rawTransaction), 201);
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return errorResponse('Unauthorized', 401);
    }
    if (error instanceof ServiceError) {
      return errorResponse(error.message, error.statusCode, error.code, error.details);
    }
    logError('Error creating transaction', error);
    return errorResponse('Failed to create transaction', 500);
  }
};
