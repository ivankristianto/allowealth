export interface CategoryNavItem {
  categoryId: string;
  categoryName: string;
  categoryIcon: string;
  spent: string;
  budgetLimit: string | null;
  recurringTotal: string | null;
  period: string;
}

export function readCategoryRow({ dataset }: HTMLElement): CategoryNavItem {
  return {
    categoryId: dataset.categoryId || '',
    categoryName: dataset.categoryName || '',
    categoryIcon: dataset.categoryIcon || 'tag',
    spent: dataset.spent || '0',
    budgetLimit: dataset.budgetLimit || null,
    recurringTotal: dataset.recurringTotal || null,
    period: dataset.period || '',
  };
}

export function listedCategoryRows(): HTMLElement[] {
  return [
    ...document.querySelectorAll<HTMLElement>(
      ':is([data-budget-table-row], [data-report-category-row]):not([hidden]) [data-view-details]'
    ),
  ];
}

export function getOrderedCategories(): CategoryNavItem[] {
  return listedCategoryRows().map(readCategoryRow);
}
