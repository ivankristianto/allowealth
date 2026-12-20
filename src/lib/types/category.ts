/**
 * Shared TypeScript types for Category entities
 *
 * NOTE: Input types (CreateCategoryInput, UpdateCategoryInput) are now
 * exported from @/lib/validation to maintain a single source of truth.
 * Filter types are also exported from validation to avoid duplication.
 *
 * Import Input types from: @/lib/validation
 */

import type { CategoryIntent, CategoryType } from '@/lib/enums';

// Re-export enums from validation for convenience
export type { CategoryIntent, CategoryType };

// Database model (from schema)
// Note: Budget-related fields (percentage, budget_amount, currency) are now in the budgets table
export interface Category {
  id: string;
  workspace_id: string;
  created_by_user_id: string;
  name: string;
  type: CategoryType;
  intent?: CategoryIntent;
  description: string | null; // Optional description, max 200 chars
  icon: string;
  color: string;
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
}

// Output types (with computed fields for API responses)
export interface CategoryOutput extends Omit<Category, 'workspace_id' | 'created_by_user_id'> {
  transaction_count?: number; // Number of transactions using this category
}

// Budget status for a category
export interface CategoryBudgetStatus {
  category_id: string;
  category_name: string;
  budget_amount: string;
  spent_amount: string;
  remaining: string;
  percentage_used: number;
  status: 'ok' | 'warning' | 'exceeded';
}
