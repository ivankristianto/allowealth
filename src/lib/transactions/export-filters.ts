import { addDaysISO, parseMonthKey } from '@/lib/utils/date';
import { narrowingFiltersFrom, NARROWING_FILTER_KEYS } from '@/lib/utils/transaction-filter-chips';
import {
  accountService,
  categoryService,
  transactionService,
  workspaceMetaService,
  workspaceService,
} from '@/services';
import type { TransactionFilters } from '@/services/transaction.service';
import { DATE_ONLY, invalidFilter, transactionListFilters } from './list-filters';

const EXPORT_PARAMS: ReadonlySet<string> = new Set([
  'type',
  'month',
  'start_date',
  'end_date',
  'currency',
  ...NARROWING_FILTER_KEYS,
]);

function refuseUnknownParams(params: URLSearchParams): void {
  for (const key of params.keys()) {
    if (!EXPORT_PARAMS.has(key)) throw invalidFilter(`Unknown parameter: ${key}`);
    if (params.getAll(key).length > 1) throw invalidFilter(`Send ${key} only once`);
  }
}

function isRealDay(day: string): boolean {
  const date = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(day);
}

function refuseInvalidPeriod(params: URLSearchParams): void {
  const month = params.get('month');
  const dates = (['start_date', 'end_date'] as const).filter((key) => params.get(key));
  if (month && (!parseMonthKey(month) || /-0/.test(month))) {
    throw invalidFilter('Invalid month: use MM-YYYY, or MM-YYYY_MM-YYYY for a range');
  }
  if (month && dates.length > 0) {
    throw invalidFilter('Use month, or start_date and end_date, not both');
  }
  for (const key of dates) {
    const value = params.get(key)!;
    const day = value.slice(0, 10);
    const isCalendarDay = DATE_ONLY.test(day) && isRealDay(day);
    if (!isCalendarDay || !/^(T.+)?$/.test(value.slice(10))) {
      throw invalidFilter(`Invalid ${key} format: use YYYY-MM-DD`);
    }
  }
}

async function refuseUnknownIds(params: URLSearchParams, workspaceId: string): Promise<void> {
  const asked = narrowingFiltersFrom(params);
  for (const key of ['category_ids', 'account_ids'] as const) {
    if (params.get(key) && asked[key].length === 0) throw invalidFilter(`Invalid ${key} parameter`);
  }
  const categoryIds = [asked.category_id, ...asked.category_ids].filter(Boolean);
  const accountIds = [asked.account_id, ...asked.account_ids].filter(Boolean);
  const refuseMissing = (ids: string[], known: { id: string }[], message: string) => {
    const knownIds = new Set(known.map(({ id }) => id));
    if (ids.some((id) => !knownIds.has(id))) throw invalidFilter(message);
  };

  if (categoryIds.length > 0) {
    refuseMissing(
      categoryIds,
      await categoryService.findAll(workspaceId),
      'Category not found in this workspace'
    );
  }
  if (accountIds.length > 0) {
    refuseMissing(
      accountIds,
      await accountService.findAll(workspaceId, { includeInactive: true }),
      'Account not found in this workspace'
    );
  }
  if (asked.user_id) {
    const [members, pastMembers] = await Promise.all([
      workspaceService.getMembers(workspaceId),
      transactionService.getTransactionMembers(workspaceId),
    ]);
    refuseMissing(
      [asked.user_id],
      [...members, ...pastMembers],
      'Member not found in this workspace'
    );
  }
}

export async function transactionExportFilters(
  params: URLSearchParams,
  workspaceId: string
): Promise<TransactionFilters> {
  refuseUnknownParams(params);
  refuseInvalidPeriod(params);
  const { primary, secondary } = await workspaceMetaService.getWorkspaceCurrencies(workspaceId);
  const filters = transactionListFilters(params, workspaceId, [
    primary,
    ...(secondary ? [secondary] : []),
  ]);
  if (params.get('type') && !filters.type) {
    throw invalidFilter('Invalid type: use expense or income');
  }
  if (filters.start_date && filters.end_date && filters.start_date > filters.end_date) {
    throw invalidFilter('start_date is after end_date');
  }
  await refuseUnknownIds(params, workspaceId);
  return filters;
}

export function transactionExportFileName(
  { start_date, end_date }: Pick<TransactionFilters, 'start_date' | 'end_date'>,
  todayIso: string
): string {
  const from = start_date?.toISOString().slice(0, 10);
  const to = end_date?.toISOString().slice(0, 10);
  const span = (first: string, last: string) => (first === last ? first : `${first}_to_${last}`);
  let period = todayIso;
  if (from && to) {
    const isWholeMonths = from.endsWith('-01') && addDaysISO(to, 1).endsWith('-01');
    period = isWholeMonths ? span(from.slice(0, 7), to.slice(0, 7)) : span(from, to);
  } else if (from) {
    period = `from_${from}`;
  } else if (to) {
    period = `until_${to}`;
  }
  return `transactions_${period}.csv`;
}
