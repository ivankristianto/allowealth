/**
 * Everything the /accounts page and its `_render=html` reload need, read from one URL query.
 * The page paints its first load from this and the API renders the same partials from it.
 */

import type { PerfCollector } from '@/lib/perf';
import { ACCOUNT_TYPE_LABELS, type AccountType } from '@/lib/types/account';
import { isValidCurrency, type Currency } from '@/lib/constants/currency';
import { PERIOD_SELECTOR_MONTH_LIMIT } from '@/lib/constants/period';
import { formatMonthYear, getCurrentDateISO, getDatePartsInTimeZone } from '@/lib/utils/date';
import { firstDayOfMonth, monthOfDate } from '@/lib/finance/months';
import { queryForMonth } from '@/lib/navigation/way-back';
import { getAccountsPageData, type AccountsPageFilters } from './account-page-data.service';
import { accountChecks, type AccountCheck } from '@/lib/accounts/account-checks';
import { unpaidCardBills, type UpcomingCardBill } from '@/lib/recurring/card-bills';
import type { BondTerms } from '@/lib/accounts/bond-values';
import { billToPayByCard } from '@/lib/accounts/row-actions';
import {
  accountBalanceHistoryService,
  accountCategoryService,
  accountService,
  creditCardBillService,
  scheduleService,
  timeDepositService,
  transactionService,
  workspaceMetaService,
  workspaceService,
} from '@/services';

export interface PayingAccount {
  balance_recorded_on: string | null;
  id: string;
  name: string;
  currency: string;
  account_class: string;
}

export interface PeriodOption {
  value: string;
  label: string;
}

export interface AccountsViewInput {
  workspaceId: string;
  userId: string;
  query: URLSearchParams;
  /** Where links that drop a filter point; the page's own path */
  basePath?: string;
  perf?: PerfCollector;
  now?: Date;
}

const FIRST_YEAR = 1900;
const LAST_YEAR = 2999;
const VALID_ACCOUNT_TYPES = Object.keys(ACCOUNT_TYPE_LABELS) as AccountType[];

/** The month the query asks for; no year and month means the live current month. */
export function selectedMonthFrom(
  query: URLSearchParams,
  today: { year: number; month: number }
): { year: number; month: number; isCurrent: boolean } {
  const year = Number.parseInt(query.get('year') ?? '', 10);
  const month = Number.parseInt(query.get('month') ?? '', 10);
  if (!(year >= FIRST_YEAR && year <= LAST_YEAR && month >= 1 && month <= 12)) {
    return { ...today, isCurrent: true };
  }
  return { year, month, isCurrent: year === today.year && month === today.month };
}

/** Newest first, capped like every other month picker, plus the selected month if older. */
export function monthOptions(
  today: { year: number; month: number },
  selected: { year: number; month: number }
): PeriodOption[] {
  const options = Array.from({ length: PERIOD_SELECTOR_MONTH_LIMIT }, (_, monthsBack) => {
    const date = new Date(today.year, today.month - 1 - monthsBack, 1);
    return {
      value: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`,
      label: formatMonthYear(date),
    };
  });
  const selectedValue = `${selected.year}-${String(selected.month).padStart(2, '0')}`;
  if (!options.some((option) => option.value === selectedValue)) {
    options.push({
      value: selectedValue,
      label: formatMonthYear(new Date(selected.year, selected.month - 1, 1)),
    });
    options.sort((a, b) => b.value.localeCompare(a.value));
  }
  return options;
}

export interface FilterOption {
  value: string;
  label: string;
}

export function selectedFiltersFrom(
  query: URLSearchParams,
  categoryIds: ReadonlySet<string>
): { currencies: Currency[]; categoryIds: string[] } {
  return {
    currencies: [...new Set(query.getAll('currency'))].filter(isValidCurrency),
    categoryIds: [...new Set(query.getAll('categoryId'))].filter((id) => categoryIds.has(id)),
  };
}

export function filterOptionsFrom(
  accounts: Array<{ currency: string; category_id: string | null }>,
  categories: Array<{ id: string; name: string }>,
  selected: { currencies: string[]; categoryIds: string[] }
): { currencies: FilterOption[]; categories: FilterOption[] } {
  const currencies = new Set([
    ...accounts.map((account) => account.currency),
    ...selected.currencies,
  ]);
  const categoryIds = new Set([
    ...accounts.map((account) => account.category_id),
    ...selected.categoryIds,
  ]);
  return {
    currencies: [...currencies].sort().map((currency) => ({ value: currency, label: currency })),
    categories: categories
      .filter((category) => categoryIds.has(category.id))
      .map((category) => ({ value: category.id, label: category.name })),
  };
}

function hrefWithout(basePath: string, query: URLSearchParams, keys: string[]): string {
  const next = new URLSearchParams(query);
  for (const key of keys) next.delete(key);
  // `_render` and `_partial` belong to the island request, not to a link on the page
  for (const key of [...next.keys()]) if (key.startsWith('_')) next.delete(key);
  const search = next.toString();
  return search ? `${basePath}?${search}` : basePath;
}

/** This month's checks: last month's closing balances moved by this month's transactions. */
async function loadChecks(
  workspaceId: string,
  accounts: Parameters<typeof accountChecks>[0],
  filters: Parameters<typeof accountService.getSnapshotForMonth>[3],
  selected: { year: number; month: number },
  { now, todayIso, timeZone }: { now: Date; todayIso: string; timeZone: string },
  perf?: PerfCollector
): Promise<AccountCheck[]> {
  if (accounts.length === 0) return [];
  const firstDay = firstDayOfMonth(monthOfDate(todayIso));
  const endOfStoredDay = (dayIso: string) => new Date(`${dayIso}T23:59:59.999Z`);
  // A balance is true as of its last update; only one updated this month can show a gap
  const updatedThisMonth = new Map(
    accounts
      .map(
        (account) =>
          [account.id, getCurrentDateISO(timeZone, new Date(account.last_updated ?? 0))] as const
      )
      .filter(([, updatedDay]) => updatedDay >= firstDay && updatedDay <= todayIso)
      .map(([id, updatedDay]) => [id, endOfStoredDay(updatedDay)] as const)
  );
  const [lastMonth, netFlows] = await Promise.all([
    // getSnapshotForMonth rolls month 0 back to December
    accountService.getSnapshotForMonth(
      workspaceId,
      selected.year,
      selected.month - 1,
      filters,
      perf
    ),
    transactionService.getAccountNetFlows(
      workspaceId,
      updatedThisMonth,
      new Date(`${firstDay}T00:00:00.000Z`),
      endOfStoredDay(todayIso),
      perf
    ),
  ]);
  const startBalances = new Map(
    lastMonth.map((snapshot) => [snapshot.id, Number.parseFloat(snapshot.snapshot_balance || '0')])
  );
  return accountChecks(accounts, startBalances, netFlows, now);
}

async function loadPayBills(
  workspaceId: string,
  accounts: Array<{ type: string }>,
  perf?: PerfCollector
): Promise<Record<string, UpcomingCardBill>> {
  if (!accounts.some((account) => account.type === 'credit_card')) return {};
  const statements = await creditCardBillService.listStatements(workspaceId, perf);
  return billToPayByCard(unpaidCardBills(statements.cards));
}

export async function loadPayingAccounts(
  workspaceId: string,
  perf?: PerfCollector
): Promise<PayingAccount[]> {
  const live = await accountService.findAllForEntry(workspaceId, perf);
  return live.map((account) => ({
    id: account.id,
    name: account.name,
    currency: account.currency,
    account_class: account.account_class,
    balance_recorded_on: account.balance_recorded_on,
  }));
}

export async function loadAccountsView(input: AccountsViewInput) {
  const { workspaceId, userId, query, perf } = input;
  const basePath = input.basePath ?? '/accounts';
  const now = input.now ?? new Date();

  const [members, timeZone, categories, currencyConfig] = await Promise.all([
    workspaceService.getMembers(workspaceId),
    workspaceMetaService.getTimezone(workspaceId),
    accountCategoryService.findAll(workspaceId),
    workspaceMetaService.getWorkspaceCurrencies(workspaceId),
  ]);

  // The legacy `view=mine` link still means the signed-in member's accounts
  const ownerParam = query.get('user_id') || (query.get('view') === 'mine' ? userId : '');
  const ownerUserId = members.some((member) => member.id === ownerParam) ? ownerParam : undefined;

  const filters: AccountsPageFilters = { user_id: workspaceId };
  const type = query.get('type');
  if (type && VALID_ACCOUNT_TYPES.includes(type as AccountType)) filters.type = type as AccountType;
  const selectedFilters = selectedFiltersFrom(
    query,
    new Set(categories.map((category) => category.id))
  );
  if (selectedFilters.currencies.length > 0) filters.currencies = selectedFilters.currencies;
  if (selectedFilters.categoryIds.length > 0) filters.category_ids = selectedFilters.categoryIds;
  if (ownerUserId) filters.owner_user_id = ownerUserId;

  const today = getDatePartsInTimeZone(timeZone, now);
  const todayIso = getCurrentDateISO(timeZone, now);
  const selected = selectedMonthFrom(query, today);
  const periodLabel = formatMonthYear(new Date(selected.year, selected.month - 1, 1));
  const currencies = [currencyConfig.primary, currencyConfig.secondary].filter(
    (value): value is Currency => Boolean(value) && isValidCurrency(value as string)
  );

  const [pageData, closedCount, ownerAccounts] = await Promise.all([
    getAccountsPageData(
      {
        workspaceId,
        filters,
        ownerUserId,
        year: selected.year,
        month: selected.month,
        isViewingCurrentMonth: selected.isCurrent,
        now,
        todayIso,
        currencies,
        categoryNamesById: new Map(categories.map((category) => [category.id, category.name])),
        perf,
      },
      { accountService, transactionService, timeDepositService }
    ),
    accountService.countClosed(workspaceId, ownerUserId),
    accountService.findAll(
      workspaceId,
      { owner_user_id: ownerUserId, includeInactive: true },
      perf
    ),
  ]);

  const [monthEnds, bondTerms] = await Promise.all([
    accountBalanceHistoryService.getMonthEnds(
      pageData.accounts,
      workspaceId,
      { last: selected, isCurrent: selected.isCurrent, timeZone },
      perf
    ),
    selected.isCurrent
      ? scheduleService.bondTerms(workspaceId, perf)
      : new Map<string, BondTerms>(),
  ]);
  const [checks, payBills] = selected.isCurrent
    ? await Promise.all([
        loadChecks(
          workspaceId,
          pageData.accounts,
          filters,
          selected,
          { now, todayIso, timeZone },
          perf
        ),
        loadPayBills(workspaceId, pageData.accounts, perf),
      ])
    : [[], {}];

  return {
    ...pageData,
    checks,
    payBills,
    monthEnds,
    bondTerms,
    members,
    categories,
    currencies,
    ownerUserId,
    isPersonalView: ownerUserId === userId,
    ownerNames: Object.fromEntries(members.map((member) => [member.id, member.name])),
    todayIso,
    timeZone,
    isCurrentMonth: selected.isCurrent,
    selectedPeriod: `${selected.year}-${String(selected.month).padStart(2, '0')}`,
    periodLabel,
    periodStart: new Date(selected.year, selected.month - 1, 0),
    periodEnd: selected.isCurrent
      ? new Date(today.year, today.month - 1, today.day)
      : new Date(selected.year, selected.month, 0),
    monthOptions: monthOptions(today, selected),
    closedCount,
    defaultCategoryId:
      categories.find((category) => category.is_system && !category.is_liability)?.id ||
      categories[0]?.id ||
      '',
    filterOptions: filterOptionsFrom(ownerAccounts, categories, selectedFilters),
    selectedFilters,
    activeFilterCount:
      (ownerUserId ? 1 : 0) +
      (filters.type ? 1 : 0) +
      selectedFilters.currencies.length +
      selectedFilters.categoryIds.length,
    hasActiveFilters: Boolean(
      query.get('search') ||
      filters.type ||
      filters.currencies ||
      filters.category_ids ||
      ownerParam
    ),
    clearFiltersHref: hrefWithout(basePath, query, [
      'user_id',
      'view',
      'currency',
      'categoryId',
      'type',
    ]),
    currentMonthHref: hrefWithout(basePath, query, ['year', 'month']),
    allAccountsHref: hrefWithout(basePath, query, ['user_id', 'view']),
    accountsQuery: queryForMonth('/accounts', query, selected).toString(),
  };
}

export type AccountsView = Awaited<ReturnType<typeof loadAccountsView>>;
