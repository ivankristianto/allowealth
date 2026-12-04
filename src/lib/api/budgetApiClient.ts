/** Budget overview as JSON. The page's HTML reloads go through its island group. */

import type { BudgetSummary } from '@/services';

/** JSON response from standard requests */
export interface FetchBudgetOverviewJsonResponse {
  success: boolean;
  data: BudgetSummary;
}

// Track active request for cancellation
let activeController: AbortController | null = null;

/**
 * Cancel any in-flight fetch request
 */
export function cancelPendingRequest(): void {
  if (activeController) {
    activeController.abort();
    activeController = null;
  }
}

/**
 * Fetch budget overview as JSON
 *
 * @param year - Year to fetch
 * @param month - Month to fetch (1-12)
 * @param currency - Currency code
 */
export async function fetchBudgetOverviewJson(
  year: number,
  month: number,
  currency: Currency = 'IDR'
): Promise<BudgetSummary> {
  // Cancel any pending request
  cancelPendingRequest();

  // Create new controller for this request
  activeController = new AbortController();

  const params = new URLSearchParams({ year: String(year), month: String(month), currency });
  const url = `/api/budget/overview?${params.toString()}`;

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
      signal: activeController.signal,
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.message || `HTTP error ${response.status}`);
    }

    const json = await response.json();

    // Clear the controller reference on success
    activeController = null;

    // API wraps response in { success: true, data: {...} }
    return json.data;
  } catch (error) {
    // Don't throw on abort - it's expected behavior
    if (error instanceof Error && error.name === 'AbortError') {
      // Return empty structure for aborted requests
      return {
        total_budget: '0',
        total_spent: '0',
        total_balance: '0',
        categories_warning: 0,
        categories_exceeded: 0,
        categories: [],
      };
    }

    activeController = null;
    throw error;
  }
}

/**
 * Check if a request is currently in progress
 */
export function isRequestPending(): boolean {
  return activeController !== null;
}
