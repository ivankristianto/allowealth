import { accountCategoryService, accountService } from '@/services';

export type AccountCategoryTab = 'account' | 'liability';

export interface AccountCategoryWithCount {
  id: string;
  name: string;
  description: string | null;
  isLiability: boolean;
  isSystem: boolean;
  sortOrder: number;
  accountCount: number;
}

export interface AccountCategoryTable {
  /** Every category in the workspace, before the search filter. */
  total: number;
  /** Both tabs' rows that match the search; the page hides the other tab's rows on the client. */
  rows: AccountCategoryWithCount[];
}

export function parseAccountCategoryTab(value: string | null): AccountCategoryTab {
  return value === 'liability' ? 'liability' : 'account';
}

/** The /accounts/categories table, shared by the page's first paint and its island refresh. */
export async function loadAccountCategoryTable(
  workspaceId: string,
  search: string
): Promise<AccountCategoryTable> {
  const [categories, counts] = await Promise.all([
    accountCategoryService.findAll(workspaceId),
    accountService.countByCategory(workspaceId),
  ]);
  const countByCategory = new Map(counts.map((row) => [row.category_id, row.count]));
  const query = search.trim().toLowerCase();

  const rows = categories
    .map((category) => ({
      id: category.id,
      name: category.name,
      description: category.description,
      isLiability: category.is_liability,
      isSystem: category.is_system,
      sortOrder: category.sort_order,
      accountCount: countByCategory.get(category.id) ?? 0,
    }))
    .filter(
      (category) =>
        !query ||
        category.name.toLowerCase().includes(query) ||
        (category.description ?? '').toLowerCase().includes(query)
    );

  return { total: categories.length, rows };
}
