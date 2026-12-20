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

/** One page of the Schedules list: holdings with a payment ahead first, then templates. */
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
  const [pendingResult, hasTemplates, calendar, nextPayments] = await Promise.all([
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
    wants('templates') && params.type !== 'expense'
      ? scheduleService.listNextHoldingPayments(workspaceId)
      : undefined,
  ]);
  // The template slice depends on how many holdings fill the page first
  const templates = wants('templates')
    ? await loadTemplatePage(workspaceId, params, nextPayments, perf)
    : undefined;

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
    templates,
  };
}

/**
 * One page of the Schedules list: holdings with a payment ahead first, then templates. A page
 * past the end (an old URL, or the last row on the last page gone) shows the last page.
 */
async function loadTemplatePage(
  workspaceId: string,
  params: RecurringOverviewParams,
  all: NextHoldingPaymentsResponse | undefined,
  perf?: PerfCollector
): Promise<RecurringTemplatePage> {
  const limit = RECURRING_TEMPLATE_LIMIT;
  const holdings = filterHoldings(all?.payments ?? [], params);
  const slice = (page: number) => {
    const start = (page - 1) * limit;
    const shown = holdings.slice(start, start + limit);
    return {
      page,
      shown,
      offset: Math.max(0, start - holdings.length),
      room: limit - shown.length,
    };
  };
  const findTemplates = (view: ReturnType<typeof slice>) =>
    recurringTemplateService.findAll(
      workspaceId,
      {
        status: 'all',
        type: params.type === 'all' ? undefined : params.type,
        search: params.search || undefined,
        offset: view.offset,
        // A page full of holdings still needs the template total
        limit: Math.max(1, view.room),
      },
      perf
    );

  let view = slice(params.page);
  let result = await findTemplates(view);
  const lastPage = Math.ceil((result.total + holdings.length) / limit);
  if (params.page > lastPage && lastPage > 0) {
    view = slice(lastPage);
    result = await findTemplates(view);
  }
  return {
    templates: view.room === 0 ? [] : result.templates,
    holdings: view.shown,
    total: result.total + holdings.length,
    page: view.page,
    limit,
    currency: all?.currency ?? DEFAULT_CURRENCY,
    // Read from every holding, so a search does not make the owners come and go
    showOwner: new Set(all?.payments.map((holding) => holding.owner_name)).size > 1,
  };
}
