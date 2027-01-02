export function generateTestId(): string {
  return `e2e-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
}

/**
 * Common test amounts in IDR.
 * Use these for consistent, readable test assertions.
 */
export const TEST_AMOUNTS = {
  SMALL_EXPENSE: 50000,
  MEDIUM_EXPENSE: 250000,
  MEDIUM_INCOME: 5000000,
  LARGE_INCOME: 15000000,
  BUDGET_SMALL: 500000,
  BUDGET_MEDIUM: 1500000,
} as const;

export const E2E_SEED_MONTHS = 6;
export const MONTHS_BEFORE_E2E_SEED = E2E_SEED_MONTHS + 1;
