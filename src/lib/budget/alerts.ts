import {
  decimalSubtract,
  decimalDivide,
  decimalMultiply,
  decimalCompare,
} from '@/lib/utils/decimal';

export type BudgetStatus = 'healthy' | 'warning' | 'exceeded';

export interface BudgetAlert {
  category: string;
  budget: string;
  spent: string;
  percentage: number;
  status: 'warning' | 'exceeded';
  remaining: string;
  overage: string;
}

export const ALERT_THRESHOLDS = {
  WARNING: 80, // 80% of budget
  EXCEEDED: 100, // over 100% of budget; exactly 100% is on budget
} as const;

/**
 * Calculate budget status based on percentage used
 *
 * @param budget - Budget amount as string
 * @param spent - Amount spent as string
 * @returns Budget status ('healthy', 'warning', or 'exceeded')
 *
 * @example
 * calculateBudgetStatus('100', '50') // Returns 'healthy'
 * calculateBudgetStatus('100', '85') // Returns 'warning'
 * calculateBudgetStatus('100', '100') // Returns 'warning' (on budget, not over)
 * calculateBudgetStatus('100', '120') // Returns 'exceeded'
 */
export function calculateBudgetStatus(budget: string, spent: string): BudgetStatus {
  if (decimalCompare(budget, '0') <= 0) {
    return 'healthy';
  }

  // Compare spent * 100 with budget * threshold so a rounded percentage can't cross a boundary.
  const spentTimes100 = decimalMultiply(spent, '100');
  if (decimalCompare(spentTimes100, decimalMultiply(budget, ALERT_THRESHOLDS.EXCEEDED)) > 0) {
    return 'exceeded';
  }
  if (decimalCompare(spentTimes100, decimalMultiply(budget, ALERT_THRESHOLDS.WARNING)) >= 0) {
    return 'warning';
  }

  return 'healthy';
}

/**
 * Calculate budget alert details
 *
 * @param category - Category name
 * @param budget - Budget amount as string
 * @param spent - Amount spent as string
 * @returns Budget alert object or null if no alert
 *
 * @example
 * calculateBudgetAlert('Food', '100', '85') // Returns warning alert
 * calculateBudgetAlert('Food', '100', '100') // Returns exceeded alert
 * calculateBudgetAlert('Food', '100', '50') // Returns null (no alert)
 */
export function calculateBudgetAlert(
  category: string,
  budget: string,
  spent: string
): BudgetAlert | null {
  const status = calculateBudgetStatus(budget, spent);
  if (status === 'healthy') {
    return null;
  }

  const percentage = parseFloat(decimalDivide(decimalMultiply(spent, '100'), budget));
  const remaining = decimalSubtract(budget, spent);
  const overage = decimalCompare(spent, budget) > 0 ? decimalSubtract(spent, budget) : '0';

  return {
    category,
    budget,
    spent,
    percentage: Math.round(percentage * 10) / 10,
    status,
    remaining,
    overage,
  };
}
