/** Data for /recurring's regions, loaded the same way for the first paint and for a reload. */

import type { PerfCollector } from '@/lib/perf';
import type {
  RecurringCalendarDay,
  RecurringOccurrenceOutput,
  RecurringTemplateOutput,
} from '@/lib/types/recurring';
import {
  buildRecurringMonthlySummary,
  type RecurringMonthlySummary,
} from '@/lib/utils/recurring-summary';
import { recurringOccurrenceService, recurringTemplateService } from '@/services';
import { RECURRING_TEMPLATE_LIMIT, type RecurringOverviewParams } from './overview-params';

export type RecurringOverviewPart = 'stats' | 'pending' | 'calendar' | 'templates';

/** `month` is everything that follows the period navigator; `templates` is the template list alone. */
export const RECURRING_OVERVIEW_PARTIALS: Record<string, RecurringOverviewPart[]> = {
  all: ['stats', 'pending', 'calendar', 'templates'],
  month: ['stats', 'pending', 'calendar'],
  templates: ['templates'],
};

export interface RecurringOverviewData {
  summary?: RecurringMonthlySummary;
  pending?: { occurrences: RecurringOccurrenceOutput[]; hasTemplates: boolean };
  calendar?: RecurringCalendarDay[];
  templates?: { templates: RecurringTemplateOutput[]; total: number; page: number; limit: number };
}

export async function loadRecurringOverview(
  workspaceId: string,
  params: RecurringOverviewParams,
  parts: RecurringOverviewPart[],
  perf?: PerfCollector
): Promise<RecurringOverviewData> {
  const wants = (part: RecurringOverviewPart) => parts.includes(part);
  const [year, month] = params.month.split('-').map(Number);
  const findTemplates = (page: number) =>
    recurringTemplateService.findAll(
      workspaceId,
      {
        status: 'all',
        type: params.type === 'all' ? undefined : params.type,
        search: params.search || undefined,
        page,
        limit: RECURRING_TEMPLATE_LIMIT,
      },
      perf
    );

  const [pendingResult, hasTemplates, calendar, templateResult] = await Promise.all([
    wants('stats') || wants('pending')
      ? recurringOccurrenceService.findPending(
          workspaceId,
          { month: params.month, status: 'pending' },
          perf
        )
      : undefined,
    // The filtered template total says nothing about whether the workspace has any
    wants('pending') ? recurringTemplateService.hasTemplates(workspaceId) : undefined,
    wants('calendar')
      ? recurringOccurrenceService.getCalendarData(workspaceId, year, month)
      : undefined,
    wants('templates') ? findTemplates(params.page) : undefined,
  ]);

  // A page past the end (an old URL, or the last template on the last page cancelled) shows the last page
  const lastPage = Math.ceil((templateResult?.total ?? 0) / RECURRING_TEMPLATE_LIMIT);
  const templates =
    templateResult &&
    templateResult.templates.length === 0 &&
    params.page > lastPage &&
    lastPage > 0
      ? await findTemplates(lastPage)
      : templateResult;

  return {
    // Counted from the queue the page shows, so the strip and the queue always agree
    summary:
      wants('stats') && pendingResult
        ? buildRecurringMonthlySummary(pendingResult.occurrences)
        : undefined,
    pending:
      wants('pending') && pendingResult
        ? { occurrences: pendingResult.occurrences, hasTemplates: hasTemplates ?? false }
        : undefined,
    calendar,
    templates: templates
      ? {
          templates: templates.templates,
          total: templates.total,
          page: templates.page,
          limit: templates.limit,
        }
      : undefined,
  };
}
