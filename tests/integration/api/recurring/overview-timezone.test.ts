import { afterEach, describe, expect, setSystemTime, spyOn, test } from 'bun:test';
import type { APIContext } from 'astro';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { getPendingOccurrenceTiming } from '@/components/organisms/recurring-ui';
import { parsePartials } from '@/lib/islands/partials';
import { GET } from '@/pages/api/recurring/overview';
import {
  recurringOccurrenceService,
  recurringTemplateService,
  workspaceMetaService,
} from '@/services';

describe('Recurring overview workspace dates', () => {
  const workspaceId = 'workspace-recurring-timezone';

  async function renderOverview(instant: string, timeZone: string) {
    setSystemTime(new Date(instant));
    const getTimezone = spyOn(workspaceMetaService, 'getTimezone').mockResolvedValue(timeZone);
    const findPending = spyOn(recurringOccurrenceService, 'findPending').mockResolvedValue({
      occurrences: [],
      total: 0,
    });
    const getCalendarData = spyOn(recurringOccurrenceService, 'getCalendarData').mockResolvedValue(
      []
    );
    const hasTemplates = spyOn(recurringTemplateService, 'hasTemplates').mockResolvedValue(true);
    // Bun cannot render .astro files directly. Capture the real route's rendering props.
    const renderToString = spyOn(AstroContainer.prototype, 'renderToString').mockImplementation(
      async (_component, options) => JSON.stringify(options?.props)
    );

    try {
      const url = new URL('http://localhost/api/recurring/overview?_render=html&_partial=month');
      const context = {
        url,
        request: new Request(url, { headers: { 'X-Requested-With': 'XMLHttpRequest' } }),
        locals: { user: { id: 'user-recurring-timezone', workspaceId, role: 'member' } },
      } as APIContext;
      const response = await GET(context);

      expect(response.status).toBe(200);
      expect(getTimezone).toHaveBeenCalledWith(workspaceId);
      const { pending, calendar } = parsePartials(await response.text());
      return {
        pending: JSON.parse(pending) as { todayIso: string; monthLabel: string },
        calendar: JSON.parse(calendar) as { todayIso: string; year: number; month: number },
        pendingQuery: findPending.mock.calls[0],
      };
    } finally {
      renderToString.mockRestore();
      hasTemplates.mockRestore();
      getCalendarData.mockRestore();
      findPending.mockRestore();
      getTimezone.mockRestore();
    }
  }

  afterEach(() => setSystemTime());

  test.each([
    {
      timeZone: 'Pacific/Kiritimati',
      instant: '2026-10-31T10:15:00Z',
      today: '2026-11-01',
      monthFilter: '2026-11',
      monthLabel: 'November 2026',
      month: 11,
    },
    {
      timeZone: 'Pacific/Pago_Pago',
      instant: '2026-11-01T10:45:00Z',
      today: '2026-10-31',
      monthFilter: '2026-10',
      monthLabel: 'October 2026',
      month: 10,
    },
  ])('defaults to the workspace month at $instant in $timeZone', async (fixture) => {
    const { pending, calendar, pendingQuery } = await renderOverview(
      fixture.instant,
      fixture.timeZone
    );

    expect(pendingQuery).toEqual([
      workspaceId,
      { month: fixture.monthFilter, status: 'pending' },
      undefined,
    ]);
    expect(pending).toMatchObject({ monthLabel: fixture.monthLabel, todayIso: fixture.today });
    expect(calendar).toMatchObject({ year: 2026, month: fixture.month, todayIso: fixture.today });
  });

  test.each([
    {
      timeZone: 'Pacific/Kiritimati',
      instant: '2026-03-15T10:15:00Z',
      today: '2026-03-16',
      dueDates: ['2026-03-15', '2026-03-16', '2026-03-17'],
    },
    {
      timeZone: 'Pacific/Pago_Pago',
      instant: '2026-03-15T10:45:00Z',
      today: '2026-03-14',
      dueDates: ['2026-03-13', '2026-03-14', '2026-03-15'],
    },
  ])('uses the workspace day for the recurring queue at $instant in $timeZone', async (fixture) => {
    const { pending } = await renderOverview(fixture.instant, fixture.timeZone);

    expect(pending.monthLabel).toBe('March 2026');
    expect(
      fixture.dueDates.map((due_date) =>
        getPendingOccurrenceTiming({ due_date, status: 'pending' }, pending.todayIso)
      )
    ).toEqual(['Overdue', 'Due today', 'Scheduled']);
    expect(pending.todayIso).toBe(fixture.today);
  });
});
