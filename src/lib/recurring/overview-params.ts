/** URL state of /recurring. The page, its island route and its client all read it through here. */

export type RecurringView = 'list' | 'calendar';
export type RecurringTypeFilter = 'all' | 'income' | 'expense';

export interface RecurringOverviewParams {
  view: RecurringView;
  /** YYYY-MM */
  month: string;
  /** Template list filters */
  type: RecurringTypeFilter;
  search: string;
  page: number;
  /** Upcoming queue filter */
  pending: RecurringTypeFilter;
}

export const RECURRING_TEMPLATE_LIMIT = 10;

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

function parseTypeFilter(value: string | null): RecurringTypeFilter {
  return value === 'income' || value === 'expense' ? value : 'all';
}

export function parseRecurringOverviewParams(
  params: URLSearchParams,
  currentMonth: string
): RecurringOverviewParams {
  const month = params.get('month') ?? '';
  const page = Number.parseInt(params.get('page') ?? '', 10);
  return {
    view: params.get('view') === 'calendar' ? 'calendar' : 'list',
    month: MONTH_PATTERN.test(month) ? month : currentMonth,
    type: parseTypeFilter(params.get('type')),
    search: params.get('search')?.trim() ?? '',
    page: Number.isFinite(page) && page > 0 ? page : 1,
    pending: parseTypeFilter(params.get('pending')),
  };
}

/** Writes the state onto `params`, leaving defaults out so a plain /recurring stays plain. */
export function writeRecurringOverviewParams(
  params: URLSearchParams,
  state: RecurringOverviewParams
): URLSearchParams {
  params.set('view', state.view);
  params.set('month', state.month);
  const optional: Array<[string, string, boolean]> = [
    ['type', state.type, state.type !== 'all'],
    ['search', state.search, state.search !== ''],
    ['page', String(state.page), state.page > 1],
    ['pending', state.pending, state.pending !== 'all'],
  ];
  for (const [key, value, keep] of optional) {
    if (keep) params.set(key, value);
    else params.delete(key);
  }
  return params;
}

export function formatRecurringMonthLabel(month: string): string {
  const [year, monthNumber] = month.split('-').map(Number);
  return new Date(year, monthNumber - 1, 1).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });
}
