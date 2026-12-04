/** Budget history as JSON. The page's HTML reloads go through its island group. */

import type { MonthlyBudgetHistory } from '@/services';

/** JSON response from standard requests */
export interface FetchBudgetHistoryJsonResponse {
  success: boolean;
  data: MonthlyBudgetHistory[];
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
 * Fetch budget history as JSON
 *
 * @param year - Year to fetch history for
 * @param currency - Currency code
 */
export async function fetchBudgetHistoryJson(
  year: number,
  currency: Currency
): Promise<MonthlyBudgetHistory[]> {
  // Cancel any pending request
  cancelPendingRequest();

  // Create new controller for this request
  activeController = new AbortController();

  const params = new URLSearchParams({ year: String(year), currency });
  const url = `/api/budget/history?${params.toString()}`;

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

    // API wraps response in { success: true, data: [...] }
    return json.data || [];
  } catch (error) {
    // Don't throw on abort - it's expected behavior
    if (error instanceof Error && error.name === 'AbortError') {
      return [];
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
