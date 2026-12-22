import type { RecurringView } from './overview-params';

export type RecurringNavView = RecurringView | 'coverage';

export const RECURRING_COVERAGE_PATH = '/recurring/forecast';

export const RECURRING_NAV_VIEWS: ReadonlyArray<{ id: RecurringNavView; label: string }> = [
  { id: 'list', label: 'Queue' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'templates', label: 'Templates' },
  { id: 'coverage', label: 'Coverage' },
];

export function isRecurringNavView(value: string | undefined): value is RecurringNavView {
  return RECURRING_NAV_VIEWS.some((view) => view.id === value);
}

export function recurringViewHref(view: RecurringNavView, carried: URLSearchParams): string {
  if (view === 'coverage') {
    const month = carried.get('month');
    return month
      ? `${RECURRING_COVERAGE_PATH}?${new URLSearchParams({ month })}`
      : RECURRING_COVERAGE_PATH;
  }
  const params = new URLSearchParams(carried);
  params.set('view', view);
  return `/recurring?${params}`;
}
