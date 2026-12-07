import { sumDailyTotals, type DailyTotal } from './transaction-grouping';

/** URL parameter a chip removes a value from. */
export type FilterChipParam =
  'search' | 'category_ids' | 'category_id' | 'account_ids' | 'account_id' | 'user_id';

export interface FilterChip {
  param: FilterChipParam;
  /** The id (or search text) the chip's remove button takes out of `param` */
  value: string;
  label: 'Search' | 'Category' | 'Account' | 'Member';
  name: string;
}

export interface ActiveFilters {
  search?: string;
  categoryIds?: string[];
  categoryId?: string;
  accountIds?: string[];
  accountId?: string;
  userId?: string;
}

interface Named {
  id: string;
  name: string;
}

/** One removable chip per active filter value, named from the workspace's lists. */
export function buildFilterChips(
  filters: ActiveFilters,
  names: { categories?: Named[]; accounts?: Named[]; members?: Named[] }
): FilterChip[] {
  const nameOf = (list: Named[] | undefined, id: string) =>
    list?.find((item) => item.id === id)?.name ?? 'Unknown';
  const chips: FilterChip[] = [];
  const search = filters.search?.trim();
  if (search) chips.push({ param: 'search', value: search, label: 'Search', name: search });
  for (const id of filters.categoryIds ?? []) {
    chips.push({
      param: 'category_ids',
      value: id,
      label: 'Category',
      name: nameOf(names.categories, id),
    });
  }
  if (filters.categoryId && !filters.categoryIds?.includes(filters.categoryId)) {
    chips.push({
      param: 'category_id',
      value: filters.categoryId,
      label: 'Category',
      name: nameOf(names.categories, filters.categoryId),
    });
  }
  for (const id of filters.accountIds ?? []) {
    chips.push({
      param: 'account_ids',
      value: id,
      label: 'Account',
      name: nameOf(names.accounts, id),
    });
  }
  if (filters.accountId && !filters.accountIds?.includes(filters.accountId)) {
    chips.push({
      param: 'account_id',
      value: filters.accountId,
      label: 'Account',
      name: nameOf(names.accounts, filters.accountId),
    });
  }
  if (filters.userId) {
    chips.push({
      param: 'user_id',
      value: filters.userId,
      label: 'Member',
      name: nameOf(names.members, filters.userId),
    });
  }
  return chips;
}

/** The list's "N matching · total" line, shown only while a narrowing filter is on. */
export function matchingSummary(
  filters: ActiveFilters,
  count: number,
  dailyTotals: Record<string, DailyTotal> | undefined
): { count: number; total: number } | undefined {
  const narrowed = Boolean(
    filters.search ||
    filters.categoryId ||
    filters.categoryIds?.length ||
    filters.accountId ||
    filters.accountIds?.length ||
    filters.userId
  );
  return narrowed && dailyTotals ? { count, total: sumDailyTotals(dailyTotals) } : undefined;
}
