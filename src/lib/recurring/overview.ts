/** Data for /recurring's regions, loaded the same way for the first paint and for a reload. */

import { DEFAULT_CURRENCY } from '@/lib/constants/currency';
import type { PerfCollector } from '@/lib/perf';
import type {
  RecurringCalendarDay,
  RecurringOccurrenceOutput,
  RecurringTemplateOutput,
} from '@/lib/types/recurring';
import {
  buildRecurringMonthTotals,
  type RecurringMonthTotals,
} from '@/lib/utils/recurring-summary';
import type {
  DuplicateIncomeTemplate,
  NextHoldingPayment,
  MonthPaymentsResponse,
  NextHoldingPaymentsResponse,
  OpenPaymentsResponse,
} from '@/lib/contracts/schedule';
import {
  creditCardBillService,
  recurringOccurrenceService,
  recurringTemplateService,
  scheduleService,
  workspaceMetaService,
} from '@/services';
import { firstDayOfMonth, lastDayOfMonth, monthOfDate } from '@/lib/finance/months';
import {
  cardBillsForQueue,
  cardCycleOverview,
  unpaidCardBills,
  type CardCycleOverview,
  type UpcomingCardBill,
} from './card-bills';
import { editedPayments, paymentOutlook, type PaymentHistory } from './next-payment';
import { nextPaymentLabel } from './payment-words';
import { openBillsCarryMonth, upcomingMonths } from './lookahead';
import { groupUpcomingByMonth, type UpcomingMonth } from './upcoming';
import {
  RECURRING_TEMPLATE_LIMIT,
  type RecurringOverviewParams,
  type RecurringView,
} from './overview-params';

export type RecurringOverviewPart = 'stats' | 'pending' | 'calendar' | 'upcoming' | 'templates';

export const RECURRING_OVERVIEW_PARTIALS: Record<string, RecurringOverviewPart[]> = {
  all: ['stats', 'pending', 'calendar', 'upcoming', 'templates'],
  month: ['stats', 'pending', 'calendar'],
  templates: ['templates'],
};

const VIEW_PARTS: Record<RecurringView, RecurringOverviewPart[]> = {
  list: ['stats', 'pending', 'upcoming'],
  calendar: ['stats', 'calendar', 'upcoming'],
  templates: ['templates'],
};

export function recurringViewParts(
  view: RecurringView,
  parts: RecurringOverviewPart[] = RECURRING_OVERVIEW_PARTIALS.all!
): RecurringOverviewPart[] {
  return parts.filter((part) => VIEW_PARTS[view].includes(part));
}

export interface RecurringOverviewData {
  summary?: RecurringMonthTotals;
  duplicates?: DuplicateIncomeTemplate[];
  pending?: {
    occurrences: RecurringOccurrenceOutput[];
    hasTemplates: boolean;
    scheduled: OpenPaymentsResponse;
    cardBills: UpcomingCardBill[];
  };
  calendar?: { days: RecurringCalendarDay[]; scheduled: MonthPaymentsResponse };
  upcoming?: { months: UpcomingMonth[] };
  templates?: RecurringTemplatePage;
}

export interface RecurringTemplateRow extends RecurringTemplateOutput {
  history: PaymentHistory;
  nextLabel: string;
}

export interface RecurringTemplatePage {
  templates: RecurringTemplateRow[];
  holdings: NextHoldingPayment[];
  /** Templates and holdings together, for the pagination. */
  total: number;
  cancelledCount: number;
  showCancelled: boolean;
  page: number;
  limit: number;
  /** Primary currency of the workspace, for converted holding amounts. */
  currency: string;
  showOwner: boolean;
  cards: CardCycleOverview[];
}

/** Holdings the list's filters let through: the Income tab only, matched by name like templates. */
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

/** The queue's share of the month: a received payment is done, like a confirmed occurrence. */
function openPayments({ received, ...open }: MonthPaymentsResponse): OpenPaymentsResponse {
  return open;
}

export async function loadRecurringOverview(
  workspaceId: string,
  params: RecurringOverviewParams,
  parts: RecurringOverviewPart[],
  perf?: PerfCollector
): Promise<RecurringOverviewData> {
  const wants = (part: RecurringOverviewPart) => parts.includes(part);
  const [year, month] = params.month.split('-').map(Number);
  const wantsCards =
    wants('pending') || wants('upcoming') || (wants('templates') && params.type === 'expense');
  const cardStatementsLoad = wantsCards
    ? creditCardBillService.listStatements(workspaceId, perf)
    : Promise.resolve(undefined);
  const unpaidBillsLoad = cardStatementsLoad.then((loaded) => unpaidCardBills(loaded?.cards ?? []));
  const [
    monthResult,
    carriedOccurrences,
    hasTemplates,
    calendar,
    scheduled,
    nextPayments,
    upcoming,
    cardStatements,
    unpaidBills,
  ] = await Promise.all([
    wants('stats') || wants('pending')
      ? recurringOccurrenceService.findPending(
          workspaceId,
          { month: params.month, status: 'all' },
          perf
        )
      : undefined,
    wants('pending') ? loadCarriedOccurrences(workspaceId, params.month, perf) : [],
    // The filtered template total says nothing about whether the workspace has any
    wants('pending') ? recurringTemplateService.hasTemplates(workspaceId) : undefined,
    wants('calendar')
      ? recurringOccurrenceService.getCalendarData(workspaceId, year, month, {
          hideCancelled: !params.showCancelled,
        })
      : undefined,
    wants('stats') || wants('pending') || wants('calendar')
      ? scheduleService.listMonthPayments(workspaceId, params.month)
      : undefined,
    wants('templates') && params.type !== 'expense'
      ? scheduleService.listNextHoldingPayments(workspaceId)
      : undefined,
    wants('upcoming') ? loadUpcoming(workspaceId, unpaidBillsLoad, perf) : undefined,
    cardStatementsLoad,
    unpaidBillsLoad,
  ]);
  // The template slice depends on how many holdings fill the page first
  const templates = wants('templates')
    ? await loadTemplatePage(workspaceId, params, nextPayments, perf)
    : undefined;
  if (templates && params.type === 'expense') {
    templates.cards = cardCycleOverview(cardStatements?.cards ?? []);
  }

  // Last month's unpaid payments ride along in the current month's queue, not in its totals
  const inMonth = scheduled?.payments.filter((payment) => payment.month === params.month) ?? [];
  const occurrences = monthResult?.occurrences ?? [];
  const pendingOccurrences = occurrences.filter((occurrence) => occurrence.status === 'pending');

  return {
    summary:
      wants('stats') && monthResult
        ? buildRecurringMonthTotals({
            occurrences,
            openPayments: inMonth,
            receivedPayments:
              scheduled?.received.filter((payment) => payment.month === params.month) ?? [],
          })
        : undefined,
    duplicates: wants('stats') ? scheduled?.duplicate_templates : undefined,
    pending:
      wants('pending') && monthResult && scheduled
        ? {
            occurrences: [...carriedOccurrences, ...pendingOccurrences],
            hasTemplates: hasTemplates ?? false,
            scheduled: openPayments(scheduled),
            cardBills: cardStatements
              ? cardBillsForQueue(unpaidBills, params.month, cardStatements.todayIso)
              : [],
          }
        : undefined,
    calendar:
      calendar && scheduled
        ? { days: calendar, scheduled: { ...scheduled, payments: inMonth } }
        : undefined,
    upcoming,
    templates,
  };
}

async function loadCarriedOccurrences(
  workspaceId: string,
  month: string,
  perf?: PerfCollector
): Promise<RecurringOccurrenceOutput[]> {
  const todayIso = await workspaceMetaService.getWorkspaceToday(workspaceId);
  if (month !== monthOfDate(todayIso)) return [];
  const carryMonth = openBillsCarryMonth(month);
  const carried = await recurringOccurrenceService.findPending(
    workspaceId,
    {
      status: 'pending',
      due_from: firstDayOfMonth(carryMonth),
      due_before: lastDayOfMonth(carryMonth),
    },
    perf
  );
  return carried.occurrences;
}

async function loadUpcoming(
  workspaceId: string,
  cardBillsLoad: Promise<UpcomingCardBill[]>,
  perf?: PerfCollector
): Promise<NonNullable<RecurringOverviewData['upcoming']>> {
  const todayIso = await workspaceMetaService.getWorkspaceToday(workspaceId);
  const months = upcomingMonths(todayIso.slice(0, 7));
  const [pending, payments, cardBills] = await Promise.all([
    recurringOccurrenceService.findPending(
      workspaceId,
      {
        status: 'pending',
        due_from: firstDayOfMonth(months[0]!),
        due_before: lastDayOfMonth(months[months.length - 1]!),
      },
      perf
    ),
    scheduleService.listUpcomingPayments(workspaceId),
    cardBillsLoad,
  ]);
  return {
    months: groupUpcomingByMonth(
      months,
      pending.occurrences,
      payments.payments,
      todayIso,
      cardBills
    ),
  };
}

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
        hideCancelled: !params.showCancelled,
        type: params.type,
        search: params.search || undefined,
        offset: view.offset,
        // A page full of holdings still needs the template total
        limit: Math.max(1, view.room),
      },
      perf
    );

  let view = slice(params.page);
  const [first, cancelled] = await Promise.all([
    findTemplates(view),
    recurringTemplateService.findAll(
      workspaceId,
      {
        status: 'cancelled',
        type: params.type,
        search: params.search || undefined,
        limit: 1,
      },
      perf
    ),
  ]);
  let result = first;
  const lastPage = Math.ceil((result.total + holdings.length) / limit);
  if (params.page > lastPage && lastPage > 0) {
    view = slice(lastPage);
    result = await findTemplates(view);
  }
  const shownTemplates = view.room === 0 ? [] : result.templates;
  return {
    templates: await withPayments(workspaceId, shownTemplates),
    holdings: view.shown,
    total: result.total + holdings.length,
    cancelledCount: cancelled.total,
    showCancelled: params.showCancelled,
    page: view.page,
    limit,
    currency: all?.currency ?? DEFAULT_CURRENCY,
    // Read from every holding, so a search does not make the owners come and go
    showOwner: new Set(all?.payments.map((holding) => holding.owner_name)).size > 1,
    cards: [],
  };
}

async function withPayments(
  workspaceId: string,
  templates: RecurringTemplateOutput[]
): Promise<RecurringTemplateRow[]> {
  const [histories, today] = await Promise.all([
    recurringTemplateService.getPaymentHistories(
      workspaceId,
      templates.map((template) => template.id)
    ),
    workspaceMetaService.getWorkspaceToday(workspaceId),
  ]);
  return templates.map((template) => {
    const history = histories.get(template.id)!;
    const planned = editedPayments(
      { schedule: template, history, today, isPaused: template.status === 'paused' },
      {}
    );
    const next = template.nextDueDate ?? paymentOutlook(planned, today, false).next;
    return { ...template, history, nextLabel: nextPaymentLabel(template.status, next, today) };
  });
}
