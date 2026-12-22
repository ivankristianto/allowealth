/** URL state of /recurring. The page, its island route and its client all read it through here. */

const RECURRING_VIEWS = ['list', 'calendar', 'templates'] as const;
export type RecurringView = (typeof RECURRING_VIEWS)[number];
export type RecurringTypeFilter = 'all' | 'income' | 'expense';
export type RecurringTemplateTab = 'income' | 'expense';

export interface RecurringOverviewParams {
  view: RecurringView;
  /** YYYY-MM */
  month: string;
  /** Template list filters */
  type: RecurringTemplateTab;
  search: string;
  page: number;
  /** Upcoming queue filter */
  pending: RecurringTypeFilter;
  showCancelled: boolean;
}

export const RECURRING_TEMPLATE_LIMIT = 10;

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

function parseTypeFilter(value: string | null): RecurringTypeFilter {
  return value === 'income' || value === 'expense' ? value : 'all';
}

// Old links may still carry type=all, from before the list dropped that tab
export function parseTemplateTab(value: string | null | undefined): RecurringTemplateTab {
  return value === 'expense' ? 'expense' : 'income';
}

export function parseRecurringOverviewParams(
  params: URLSearchParams,
  currentMonth: string
): RecurringOverviewParams {
  const month = params.get('month') ?? '';
  const page = Number.parseInt(params.get('page') ?? '', 10);
  return {
    view: RECURRING_VIEWS.find((view) => view === params.get('view')) ?? 'list',
    month: MONTH_PATTERN.test(month) ? month : currentMonth,
    type: parseTemplateTab(params.get('type')),
    search: params.get('search')?.trim() ?? '',
    page: Number.isFinite(page) && page > 0 ? page : 1,
    pending: parseTypeFilter(params.get('pending')),
    showCancelled: params.get('cancelled') === 'show',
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
    ['type', state.type, state.type !== 'income'],
    ['search', state.search, state.search !== ''],
    ['page', String(state.page), state.page > 1],
    ['pending', state.pending, state.pending !== 'all'],
    ['cancelled', 'show', state.showCancelled],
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
