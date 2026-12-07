/**
 * Client-side calls for transaction mutations and the filter query string.
 * HTML partial reloads go through the page's island group (src/lib/islands/).
 */

import type { TransactionFilters } from '@/lib/stores/transactionFiltersStore';
import { parseMonthKeyToISO } from '@/lib/utils/date';
import { PAGINATION } from '@/lib/constants/pagination';
import { getCsrfHeaders } from '@/lib/csrf-client';

const DEFAULT_PAGE_SIZE = PAGINATION.DEFAULT_PAGE_SIZE;

/** Query params for the transaction filters; island reloads add the render params. */
export function buildTransactionParams(
  filters: Partial<TransactionFilters>,
  pageSize = DEFAULT_PAGE_SIZE
): URLSearchParams {
  const params = new URLSearchParams();

  if (filters.type) {
    params.set('type', filters.type);
  }

  if (filters.search) {
    params.set('search', filters.search);
  }

  if (filters.user_id) {
    params.set('user_id', filters.user_id);
  }

  if (filters.category_id) {
    params.set('category_id', filters.category_id);
  }

  // Handle multiple category IDs (array)
  if (filters.category_ids && filters.category_ids.length > 0) {
    params.set('category_ids', filters.category_ids.join(','));
  }

  if (filters.account_id) {
    params.set('account_id', filters.account_id);
  }

  if (filters.account_ids && filters.account_ids.length > 0) {
    params.set('account_ids', filters.account_ids.join(','));
  }

  if (filters.currency) {
    params.set('currency', filters.currency);
  }

  // Convert month filter to start_date/end_date
  // Month filter takes precedence over explicit date filters
  if (filters.month) {
    const dateRange = parseMonthKeyToISO(filters.month);
    if (dateRange) {
      params.set('start_date', dateRange.startDate);
      params.set('end_date', dateRange.endDate);
    }
  } else {
    // Use explicit date filters if no month filter
    if (filters.start_date) {
      params.set('start_date', filters.start_date);
    }

    if (filters.end_date) {
      params.set('end_date', filters.end_date);
    }
  }

  // Pagination
  const page = filters.page || 1;
  const offset = (page - 1) * pageSize;
  params.set('limit', String(pageSize));
  params.set('offset', String(offset));

  return params;
}

/**
 * Delete a transaction by ID. `keepalive` lets the request finish after the page is gone.
 */
export async function deleteTransaction(
  id: string,
  options: { keepalive?: boolean } = {}
): Promise<void> {
  const response = await fetch(`/api/transactions/${id}`, {
    method: 'DELETE',
    keepalive: options.keepalive,
    headers: getCsrfHeaders({
      Accept: 'application/json',
    }),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.message || 'Failed to delete transaction');
  }
}

export interface BulkActionPayload {
  action: 'update_category' | 'update_account' | 'delete';
  ids: string[];
  payload?: {
    category_id?: string;
    account_id?: string;
  };
}

export interface BulkActionResult {
  updated: number;
  failed: number;
  errors?: Array<{ id: string; error: string }>;
}

/**
 * Execute a bulk action on multiple transactions.
 */
export async function bulkTransactionAction(payload: BulkActionPayload): Promise<BulkActionResult> {
  const response = await fetch('/api/transactions/bulk', {
    method: 'POST',
    headers: getCsrfHeaders({
      'Content-Type': 'application/json',
      Accept: 'application/json',
    }),
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error?.message || errorData.message || 'Bulk operation failed');
  }

  const json = await response.json();
  return json.data || json;
}
