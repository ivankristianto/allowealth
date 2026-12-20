/** Data for /recurring's regions, loaded the same way for the first paint and for a reload. */

import { DEFAULT_CURRENCY } from '@/lib/constants/currency';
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
import type { NextHoldingPayment, NextHoldingPaymentsResponse } from '@/lib/contracts/schedule';
import { recurringOccurrenceService, recurringTemplateService, scheduleService } from '@/services';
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
  templates?: RecurringTemplatePage;
}

/** One page of the Schedules list: templates first, then holdings with a payment ahead. */
export interface RecurringTemplatePage {
  templates: RecurringTemplateOutput[];
  holdings: NextHoldingPayment[];
  /** Templates and holdings together, for the pagination. */
  total: number;
  page: number;
  limit: number;
  /** Primary currency of the workspace, for converted holding amounts. */
  currency: string;
  showOwner: boolean;
}

/** Holdings the list's filters let through: the Income tab and All, matched by name like templates. */
function filterHoldings(
  payments: NextHoldingPayment[],
  params: RecurringOverviewParams
): NextHoldingPayment[] {
  if (params.type === 'expense') return [];
  const needle = params.search.toLocaleLowerCase();
  return needle === ''
    ? payments
    : payments.filter((payment) => payment.name.toLocaleLowerCase().includes(needle));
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

  const [pendingResult, hasTemplates, calendar, templateResult, nextPayments] = await Promise.all([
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
    wants('templates') && params.type !== 'expense'
      ? scheduleService.listNextHoldingPayments(workspaceId)
      : undefined,
  ]);
  const holdings = filterHoldings(nextPayments?.payments ?? [], params);

  // A page past the end (an old URL, or the last template on the last page cancelled) shows the last page
  const lastPage = Math.ceil(
    ((templateResult?.total ?? 0) + holdings.length) / RECURRING_TEMPLATE_LIMIT
  );
  const templates =
    templateResult && params.page > lastPage && lastPage > 0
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
    templates: templates ? templatePage(templates, holdings, nextPayments) : undefined,
  };
}

/** Holdings follow the templates, so a page takes the holdings its template rows leave room for. */
function templatePage(
  result: { templates: RecurringTemplateOutput[]; total: number; page: number; limit: number },
  holdings: NextHoldingPayment[],
  all: NextHoldingPaymentsResponse | undefined
): RecurringTemplatePage {
  const start = Math.max(0, (result.page - 1) * result.limit - result.total);
  const room = result.limit - result.templates.length;
  return {
    templates: result.templates,
    holdings: holdings.slice(start, start + room),
    total: result.total + holdings.length,
    page: result.page,
    limit: result.limit,
    currency: all?.currency ?? DEFAULT_CURRENCY,
    // Read from every holding, so a search does not make the owners come and go
    showOwner: new Set(all?.payments.map((holding) => holding.owner_name)).size > 1,
  };
}
