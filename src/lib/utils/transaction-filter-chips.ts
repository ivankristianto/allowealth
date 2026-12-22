import { sumDailyTotals, type DailyTotal } from './transaction-grouping';

/** The filters that narrow the list, as URL parameters and store keys; type and month pick it. */
export const NARROWING_FILTER_KEYS = [
  'search',
  'category_ids',
  'category_id',
  'account_ids',
  'account_id',
  'user_id',
] as const;

export type NarrowingFilterKey = (typeof NARROWING_FILTER_KEYS)[number];

/** URL parameter a chip removes a value from. */
export type FilterChipParam = NarrowingFilterKey;

export interface FilterChip {
  param: FilterChipParam;
  /** The id (or search text) the chip's remove button takes out of `param` */
  value: string;
  label: 'Search' | 'Category' | 'Account' | 'Member';
  name: string;
}

/** The `*_ids` filters hold lists; the rest hold one value. */
export type ActiveFilters = {
  [K in NarrowingFilterKey]?: K extends `${string}_ids` ? string[] : string;
};

export function isNarrowingFilterKey(key: string): key is NarrowingFilterKey {
  return (NARROWING_FILTER_KEYS as readonly string[]).includes(key);
}

/** Every narrowing filter off, for Clear all and the reset button. */
export function emptyNarrowingFilters(): Required<ActiveFilters> {
  return {
    search: '',
    category_ids: [],
    category_id: '',
    account_ids: [],
    account_id: '',
    user_id: '',
  };
}

/** The narrowing filters a /transactions URL asks for; the type keeps every key present. */
export function narrowingFiltersFrom(params: URLSearchParams): Required<ActiveFilters> {
  const one = (key: NarrowingFilterKey) => params.get(key) ?? '';
  const list = (key: NarrowingFilterKey) => one(key).split(',').filter(Boolean);
  return {
    search: one('search'),
    category_ids: list('category_ids'),
    category_id: one('category_id'),
    account_ids: list('account_ids'),
    account_id: one('account_id'),
    user_id: one('user_id'),
  };
}

export function writeTransactionListParams(
  params: URLSearchParams,
  list: ActiveFilters & { type: string; month: string; page: number }
): void {
  for (const key of ['type', ...NARROWING_FILTER_KEYS, 'month', 'page']) params.delete(key);
  params.set('type', list.type);
  for (const key of NARROWING_FILTER_KEYS) {
    const value = list[key];
    const text = Array.isArray(value) ? value.join(',') : value;
    if (text) params.set(key, text);
  }
  if (list.month) params.set('month', list.month);
  if (list.page > 1) params.set('page', String(list.page));
}

/** True when the account filters leave exactly one account, so a list can drop that column. */
export function filtersOneAccount(
  filters: Pick<ActiveFilters, 'account_id' | 'account_ids'>
): boolean {
  const listed = new Set(filters.account_ids ?? []);
  // The service ANDs the two parameters, so both together narrow to their intersection
  if (filters.account_id) return listed.size === 0 || listed.has(filters.account_id);
  return listed.size === 1;
}

function isOn(value: string | string[] | undefined): boolean {
  return Array.isArray(value) ? value.length > 0 : Boolean(value);
}

export function countActiveSheetFilters(values: {
  search: string;
  categories: string;
  accounts: string;
  member: string;
}): number {
  return [values.search, values.categories, values.accounts, values.member].filter(
    (value) => value !== ''
  ).length;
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
  for (const id of filters.category_ids ?? []) {
    chips.push({
      param: 'category_ids',
      value: id,
      label: 'Category',
      name: nameOf(names.categories, id),
    });
  }
  if (filters.category_id && !filters.category_ids?.includes(filters.category_id)) {
    chips.push({
      param: 'category_id',
      value: filters.category_id,
      label: 'Category',
      name: nameOf(names.categories, filters.category_id),
    });
  }
  for (const id of filters.account_ids ?? []) {
    chips.push({
      param: 'account_ids',
      value: id,
      label: 'Account',
      name: nameOf(names.accounts, id),
    });
  }
  if (filters.account_id && !filters.account_ids?.includes(filters.account_id)) {
    chips.push({
      param: 'account_id',
      value: filters.account_id,
      label: 'Account',
      name: nameOf(names.accounts, filters.account_id),
    });
  }
  if (filters.user_id) {
    chips.push({
      param: 'user_id',
      value: filters.user_id,
      label: 'Member',
      name: nameOf(names.members, filters.user_id),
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
  const narrowed = NARROWING_FILTER_KEYS.some((key) => isOn(filters[key]));
  return narrowed && dailyTotals ? { count, total: sumDailyTotals(dailyTotals) } : undefined;
}
