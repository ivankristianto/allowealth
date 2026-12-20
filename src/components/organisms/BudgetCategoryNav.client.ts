/**
 * Budget Category Navigation
 *
 * Provides ordered category list for prev/next modal navigation.
 * Extracted from BudgetPage.client.ts to avoid importing its
 * module-level side effects (global event listeners) into pages
 * that only use CategoryDrillDownModal (e.g., reports pages).
 */

export interface CategoryNavItem {
  categoryId: string;
  categoryName: string;
  categoryIcon: string;
  categoryColor: string;
  spent: string;
  budgetLimit: string | null;
  period: string;
}

/** Read the filtered table order for previous and next category details. */
export function getOrderedCategories(): CategoryNavItem[] {
  const buttons = document.querySelectorAll<HTMLElement>(
    ':is([data-budget-table-row], [data-report-category-row]):not([hidden]) [data-view-details]'
  );
  const items: CategoryNavItem[] = [];

  buttons.forEach((btn) => {
    items.push({
      categoryId: btn.getAttribute('data-category-id') || '',
      categoryName: btn.getAttribute('data-category-name') || '',
      categoryIcon: btn.getAttribute('data-category-icon') || 'tag',
      categoryColor: btn.getAttribute('data-category-color') || '',
      spent: btn.dataset.spent || '0',
      budgetLimit: btn.dataset.budgetLimit || null,
      period: btn.getAttribute('data-period') || '',
    });
  });

  return items;
}
