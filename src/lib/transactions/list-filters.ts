import type { Currency } from '@/lib/constants/currency';
import { parseMonthKeyToISO } from '@/lib/utils/date';
import { narrowingFiltersFrom } from '@/lib/utils/transaction-filter-chips';
import { ServiceError, ServiceErrorCode } from '@/services/service-errors';
import type { TransactionFilters } from '@/services/transaction.service';

export const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export function invalidFilter(message: string): ServiceError {
  return new ServiceError(ServiceErrorCode.VALIDATION_ERROR, message, 400);
}

function dateParam(
  params: URLSearchParams,
  key: 'start_date' | 'end_date',
  month: string | undefined
): Date | undefined {
  const value = month ?? params.get(key);
  if (!value) return undefined;
  const isWholeLastDay = key === 'end_date' && DATE_ONLY.test(value);
  const date = new Date(isWholeLastDay ? `${value}T23:59:59.999Z` : value);
  if (Number.isNaN(date.getTime())) throw invalidFilter(`Invalid ${key} format`);
  return date;
}

export function transactionListFilters(
  params: URLSearchParams,
  workspaceId: string,
  currencies: readonly Currency[]
): TransactionFilters {
  const narrowing = narrowingFiltersFrom(params);
  const type = params.get('type');
  const requestedCurrency = params.get('currency');
  const currency = currencies.find((allowed) => allowed === requestedCurrency);
  if (requestedCurrency && !currency) throw invalidFilter('Invalid currency parameter');
  const month = parseMonthKeyToISO(params.get('month') ?? '');

  return {
    workspace_id: workspaceId,
    type: type === 'expense' || type === 'income' ? type : undefined,
    category_id: narrowing.category_id || undefined,
    category_ids: narrowing.category_ids.length > 0 ? narrowing.category_ids : undefined,
    account_id: narrowing.account_id || undefined,
    account_ids: narrowing.account_ids.length > 0 ? narrowing.account_ids : undefined,
    created_by_user_id: narrowing.user_id.trim() ? narrowing.user_id : undefined,
    currency,
    start_date: dateParam(params, 'start_date', month?.startDate),
    end_date: dateParam(params, 'end_date', month?.endDate),
    search: narrowing.search || undefined,
    include_deleted: false,
  };
}
