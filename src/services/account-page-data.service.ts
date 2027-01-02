/**
 * Data for the /accounts page: the account list for the chosen month, its reconciliation
 * against transactions, and the portfolio totals, allocation and class groups.
 */

import type { AccountClass, AccountOutput } from '@/lib/types/account';
import { ACCOUNT_CLASS_LABELS, deriveAccountClass, formatAccountType } from '@/lib/types/account';
import type { Currency } from '@/lib/constants/currency';
import { addMonths, firstDayOfMonth, lastDayOfMonth } from '@/lib/finance/months';
import type { PerfCollector } from '@/lib/perf';
import {
  calculateAccountAllocation,
  calculateAccountTotalsByCurrency,
  calculateDebtTotalsByCurrency,
  calculateReconciliation,
} from '@/lib/utils/account';
import type { AccountListFilters, AccountService } from './account.service';
import type { TransactionService } from './transaction.service';
import type { TimeDepositService } from './time-deposit.service';
import type { DepositTerm } from '@/lib/contracts/time-deposit';

type CurrentAccount = Awaited<ReturnType<AccountService['findAll']>>[number];
type SnapshotAccount = Awaited<ReturnType<AccountService['getSnapshotForMonth']>>[number];

export type AccountsPageFilters = AccountListFilters & { user_id: string };

export interface AccountsPageDataInput {
  workspaceId: string;
  filters: AccountsPageFilters;
  ownerUserId?: string;
  year: number;
  month: number;
  isViewingCurrentMonth: boolean;
  now: Date;
  todayIso: string;
  currencies: Currency[];
  categoryNamesById: Map<string, string>;
  perf?: PerfCollector;
}

export interface AccountsPageDeps {
  accountService: Pick<AccountService, 'findAll' | 'getSnapshotForMonth'>;
  transactionService: Pick<TransactionService, 'getMonthSummary'>;
  timeDepositService?: Pick<TimeDepositService, 'termsFor'>;
}

export type AccountGroupKey = AccountClass | 'time_deposit';

const GROUP_ORDER: AccountGroupKey[] = ['liquid', 'time_deposit', 'debt', 'non_liquid'];
const GROUP_LABELS: Record<AccountGroupKey, string> = {
  ...ACCOUNT_CLASS_LABELS,
  time_deposit: 'Time deposits',
};
const NO_MATURITY = '9999-12-31';

function groupKeyOf(account: AccountOutput): AccountGroupKey {
  return account.type === 'time_deposit' ? 'time_deposit' : account.account_class || 'liquid';
}

export function soonestMaturityFirst(maturityById: ReadonlyMap<string, string>) {
  return (a: AccountOutput, b: AccountOutput) =>
    (maturityById.get(a.id) ?? NO_MATURITY).localeCompare(maturityById.get(b.id) ?? NO_MATURITY) ||
    a.name.localeCompare(b.name);
}

/** Categoryless accounts are labelled with their type; a deleted category reads as null. */
function toPageAccount(
  account: CurrentAccount | SnapshotAccount,
  overrides: Pick<AccountOutput, 'account_class' | 'balance' | 'last_updated'>,
  categoryNamesById: Map<string, string>
): AccountOutput {
  return {
    id: account.id,
    name: account.name,
    type: account.type,
    account_class: overrides.account_class,
    category_id: account.category_id,
    category_name: account.category_id
      ? categoryNamesById.get(account.category_id) || null
      : formatAccountType(account.type),
    balance: overrides.balance,
    initial_balance: account.initial_balance || null,
    currency: account.currency,
    statement_day: account.statement_day ?? null,
    due_day: account.due_day ?? null,
    status: account.status ?? 'active',
    closed_at: account.closed_at ?? null,
    closed_by_user_id: account.closed_by_user_id ?? null,
    created_by_user_id: account.created_by_user_id,
    last_updated: overrides.last_updated,
    created_at: account.created_at,
    updated_at: account.updated_at,
  };
}

export function fromCurrentAccount(
  account: CurrentAccount,
  categoryNamesById: Map<string, string>
): AccountOutput {
  return toPageAccount(
    account,
    {
      account_class: account.account_class,
      balance: account.balance,
      last_updated: account.last_updated,
    },
    categoryNamesById
  );
}

export function fromSnapshot(
  snapshot: SnapshotAccount,
  categoryNamesById: Map<string, string>
): AccountOutput {
  return toPageAccount(
    snapshot,
    {
      account_class: snapshot.account_class ?? deriveAccountClass(snapshot.type),
      balance: snapshot.snapshot_balance,
      last_updated: snapshot.snapshot_date || snapshot.last_updated,
    },
    categoryNamesById
  );
}

/** The first workspace currency holding a positive non-debt balance, else the primary one. */
export function pickAllocationCurrency(
  accounts: AccountOutput[],
  currencies: Currency[]
): Currency | undefined {
  return (
    currencies.find((currency) =>
      accounts.some((account) => {
        if (account.account_class === 'debt' || account.currency !== currency) return false;
        const balance = parseFloat(account.balance || '0');
        return Number.isFinite(balance) && balance > 0;
      })
    ) ?? currencies[0]
  );
}

export function summarizeAccounts(
  accounts: AccountOutput[],
  currencies: Currency[],
  maturityById: ReadonlyMap<string, string> = new Map()
) {
  const allocationCurrency = pickAllocationCurrency(accounts, currencies);
  const byGroup = new Map<AccountGroupKey, AccountOutput[]>();
  for (const account of accounts) {
    const key = groupKeyOf(account);
    byGroup.set(key, [...(byGroup.get(key) ?? []), account]);
  }
  byGroup.get('time_deposit')?.sort(soonestMaturityFirst(maturityById));

  return {
    accountTotalsByCurrency: calculateAccountTotalsByCurrency(accounts, currencies),
    debtTotalsByCurrency: calculateDebtTotalsByCurrency(accounts, currencies),
    allocationCurrency,
    accountAllocation: allocationCurrency
      ? calculateAccountAllocation(accounts, allocationCurrency)
      : [],
    latestUpdate: accounts.reduce<Date | null>((latest, account) => {
      const updated = new Date(account.last_updated);
      return !latest || updated > latest ? updated : latest;
    }, null),
    sortedGroups: GROUP_ORDER.flatMap((key) => {
      const grouped = byGroup.get(key) ?? [];
      return grouped.length > 0
        ? [{ groupKey: key, label: GROUP_LABELS[key], accounts: grouped }]
        : [];
    }),
  };
}

async function loadAccounts(input: AccountsPageDataInput, deps: AccountsPageDeps) {
  const { workspaceId, filters, categoryNamesById, perf } = input;

  if (!input.isViewingCurrentMonth) {
    const snapshots = await deps.accountService.getSnapshotForMonth(
      workspaceId,
      input.year,
      input.month,
      filters,
      perf
    );
    const accounts = snapshots.map((snapshot) => fromSnapshot(snapshot, categoryNamesById));
    // Snapshots already include closed accounts, so they double as the reconciliation set.
    return { accounts, reconciliationAccounts: accounts };
  }

  const [current, withInactive] = await Promise.all([
    deps.accountService.findAll(workspaceId, filters, perf),
    deps.accountService.findAll(workspaceId, { ...filters, includeInactive: true }, perf),
  ]);
  return {
    accounts: current.map((account) => fromCurrentAccount(account, categoryNamesById)),
    reconciliationAccounts: withInactive.map((account) =>
      fromCurrentAccount(account, categoryNamesById)
    ),
  };
}

async function loadReconciliation(
  input: AccountsPageDataInput,
  reconciliationAccounts: AccountOutput[],
  deps: AccountsPageDeps
) {
  if (reconciliationAccounts.length === 0) return [];

  const accountIds = reconciliationAccounts.map((account) => account.id);
  const monthIso = addMonths(`${input.year}-01`, input.month - 1);
  const lastDay = input.isViewingCurrentMonth ? input.todayIso : lastDayOfMonth(monthIso);
  const periodStart = new Date(`${firstDayOfMonth(monthIso)}T00:00:00.000Z`);
  const periodEnd = new Date(`${lastDay}T23:59:59.999Z`);

  const [startSnapshots, transactionSummaries] = await Promise.all([
    // getSnapshotForMonth adds includeInactive itself and rolls month 0 back to December.
    deps.accountService.getSnapshotForMonth(
      input.workspaceId,
      input.year,
      input.month - 1,
      input.filters,
      input.perf
    ),
    Promise.all(
      input.currencies.map((currency) =>
        deps.transactionService
          .getMonthSummary(
            {
              workspace_id: input.workspaceId,
              created_by_user_id: input.ownerUserId,
              currency,
              account_ids: accountIds,
              start_date: periodStart,
              end_date: periodEnd,
            },
            input.perf
          )
          .then((summary) => ({ currency, ...summary }))
      )
    ),
  ]);

  return calculateReconciliation({
    currencies: input.currencies,
    startSnapshots: startSnapshots.map((snapshot) => ({
      currency: snapshot.currency,
      balance: snapshot.snapshot_balance,
      account_class: snapshot.account_class ?? deriveAccountClass(snapshot.type),
    })),
    endAccounts: reconciliationAccounts.map((account) => ({
      currency: account.currency,
      balance: account.balance,
      account_class: account.account_class,
    })),
    transactionSummaries,
  });
}

export async function getAccountsPageData(input: AccountsPageDataInput, deps: AccountsPageDeps) {
  const { accounts, reconciliationAccounts } = await loadAccounts(input, deps);
  const depositIds = accounts
    .filter((account) => account.type === 'time_deposit')
    .map((account) => account.id);
  const [reconciliation, depositTerms] = await Promise.all([
    loadReconciliation(input, reconciliationAccounts, deps),
    depositIds.length > 0 && deps.timeDepositService
      ? deps.timeDepositService.termsFor(input.workspaceId, depositIds, input.now)
      : Promise.resolve(new Map<string, DepositTerm>()),
  ]);
  const maturityById = new Map(
    [...depositTerms].map(([id, term]) => [id, term.maturity_date] as const)
  );

  return {
    accounts,
    reconciliation,
    depositTerms,
    ...summarizeAccounts(accounts, input.currencies, maturityById),
  };
}
