import {
  boolean,
  check,
  maxLength,
  minLength,
  nullable,
  object,
  optional,
  picklist,
  pipe,
  string,
  transform,
  type InferInput,
  type InferOutput,
} from 'valibot';
import { categoryIntentEnum, categoryTypeEnum } from '@/lib/enums';
import {
  CATEGORY_ICON_KEYS,
  DEFAULT_CATEGORY_ICON,
  isCategoryIconKey,
} from '@/lib/utils/supportedCategoryIcons';
import {
  CATEGORY_COLOR_KEYS,
  DEFAULT_CATEGORY_COLOR,
  isCategoryColorKey,
} from '@/lib/category-colors';

/**
 * Validation schemas for Category operations
 *
 * Note: Budget-related validations (percentage, budget_amount, currency) have been
 * moved to @/lib/validation/budgets.ts as part of the budget migration.
 */

// Re-export enums from shared location for convenience
export { categoryIntentEnum, categoryTypeEnum };

export const incomeSourceTypeEnum = picklist(['active', 'passive', 'other']);

// Common validation for category fields
const requiredId = (message: string) => pipe(string(), minLength(1, message));

const nameValidation = pipe(
  string(),
  minLength(3, 'Category name must be at least 3 characters'),
  maxLength(100, 'Category name must not exceed 100 characters')
);

const iconRule = pipe(
  string(),
  minLength(1, 'Icon is required'),
  // An empty value already failed above; one issue per field keeps the error shape unchanged
  check(
    (value) => value === '' || isCategoryIconKey(value),
    `Icon must be one of: ${CATEGORY_ICON_KEYS.join(', ')}`
  )
);

const iconValidation = optional(iconRule, DEFAULT_CATEGORY_ICON);

const colorRule = pipe(
  string(),
  minLength(1, 'Color is required'),
  // An empty value already failed above; one issue per field keeps the error shape unchanged
  check(
    (value) => value === '' || isCategoryColorKey(value),
    `Color must be one of: ${CATEGORY_COLOR_KEYS.join(', ')}`
  )
);

const colorValidation = optional(colorRule, DEFAULT_CATEGORY_COLOR);

const descriptionValidation = pipe(
  optional(
    nullable(pipe(string(), maxLength(200, 'Description must not exceed 200 characters'))),
    null
  ),
  transform((value) => value || null)
);

// Update variant: preserves undefined when field is absent so the service's
// `!== undefined` guard correctly skips unset fields
const descriptionUpdateValidation = optional(
  pipe(
    nullable(pipe(string(), maxLength(200, 'Description must not exceed 200 characters'))),
    transform((value) => value || null)
  )
);

// Schema for creating a category (for service layer)
export const createCategorySchema = object({
  workspace_id: requiredId('Workspace ID is required'),
  created_by_user_id: requiredId('Created by user ID is required'),
  name: nameValidation,
  type: categoryTypeEnum,
  income_source_type: optional(incomeSourceTypeEnum),
  intent: optional(categoryIntentEnum),
  description: descriptionValidation,
  icon: iconValidation,
  color: colorValidation,
});

export type CreateCategoryInput = InferInput<typeof createCategorySchema>;

// Schema for updating a category (for service layer)
export const updateCategorySchema = object({
  name: optional(nameValidation),
  type: optional(categoryTypeEnum),
  income_source_type: optional(incomeSourceTypeEnum),
  intent: optional(categoryIntentEnum),
  description: descriptionUpdateValidation,
  // No defaults for icon or color: an update that leaves either out keeps the stored value
  icon: optional(iconRule),
  color: optional(colorRule),
  is_active: optional(boolean()),
});

export type UpdateCategoryInput = InferOutput<typeof updateCategorySchema>;

// API-specific schemas that don't include user_id (comes from auth)
export const createCategoryAPISchema = object({
  name: nameValidation,
  type: categoryTypeEnum,
  income_source_type: optional(incomeSourceTypeEnum, 'other'),
  intent: optional(categoryIntentEnum),
  description: descriptionValidation,
  icon: iconValidation,
  color: colorValidation,
});

export const updateCategoryAPISchema = updateCategorySchema; // No user_id in update

// Schema for category filters
export const categoryFilterSchema = object({
  type: optional(categoryTypeEnum),
  is_active: optional(boolean()),
});

export type CategoryFilter = InferOutput<typeof categoryFilterSchema>;
