import { describe, expect, it } from 'bun:test';
import { RECURRING_NAV_VIEWS, isRecurringNavView, recurringViewHref } from './view-nav';

const hrefs = (query: string) =>
  RECURRING_NAV_VIEWS.map((view) => recurringViewHref(view.id, new URLSearchParams(query)));

describe('recurring view links', () => {
  it('names the four views in order', () => {
    expect(RECURRING_NAV_VIEWS.map((view) => view.label)).toEqual([
      'Queue',
      'Calendar',
      'Templates',
      'Coverage',
    ]);
  });

  it('carries the month to every view', () => {
    expect(hrefs('month=2026-03')).toEqual([
      '/recurring?month=2026-03&view=list',
      '/recurring?month=2026-03&view=calendar',
      '/recurring?month=2026-03&view=templates',
      '/recurring/forecast?month=2026-03',
    ]);
  });

  it('keeps page filters between the /recurring views and out of Coverage', () => {
    const [queue, , templates, coverage] = hrefs('view=templates&month=2026-03&type=expense');
    expect(queue).toBe('/recurring?view=list&month=2026-03&type=expense');
    expect(templates).toBe('/recurring?view=templates&month=2026-03&type=expense');
    expect(coverage).toBe('/recurring/forecast?month=2026-03');
  });

  it('links to the current month when none is carried', () => {
    expect(hrefs('')).toEqual([
      '/recurring?view=list',
      '/recurring?view=calendar',
      '/recurring?view=templates',
      '/recurring/forecast',
    ]);
  });

  it('recognises only its own views', () => {
    expect(isRecurringNavView('coverage')).toBe(true);
    expect(isRecurringNavView('grid')).toBe(false);
    expect(isRecurringNavView(undefined)).toBe(false);
  });
});
