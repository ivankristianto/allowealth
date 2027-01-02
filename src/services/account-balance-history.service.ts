import { and, asc, desc, eq, gte, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm';
import { type Database, type IDatabase, getActiveSchema, runTransaction } from '@/db';
import {
  CHART_MONTHS,
  buildBalanceMonths,
  chartWindow,
  monthKey,
  startOfMonth,
  startOfNextMonth,
  type BalanceAccount,
  type BalanceFlow,
  type BalanceMonth,
  type CalendarMonth,
} from '@/lib/accounts/balance-history';
import type { MonthEndBalances } from '@/lib/accounts/history-line';
import type { Currency } from '@/lib/constants/currency';
import { type PerfCollector, trackQuery } from '@/lib/perf';
import {
  addMonths,
  firstDayOfMonth,
  lastDayOfMonth,
  monthOfDate,
  monthRange,
} from '@/lib/finance/months';
import { getCurrentDateISO, getStartOfMonthInTimeZone } from '@/lib/utils/date';
import { decimalDivide } from '@/lib/utils/decimal';
import { moneyCents, sumCents } from './base/money-sql';
import { cardBalancesOnDay, cardMonthEnds, isBalanceEntry } from './card-balance.service';
import { AccountServiceError, ServiceErrorCode } from './service-errors';

export interface AccountBalanceHistory {
  account: BalanceAccount;
  months: BalanceMonth[];
  firstRecordedDay: string;
  tracksMoneyMoved: boolean;
}

export interface ListedAccount {
  id: string;
  type: string;
  balance: string;
  initial_balance?: string | null;
  created_at: Date | string;
}

const CENTS_PER_UNIT = 100;

export class AccountBalanceHistoryService {
  constructor(private db: IDatabase) {}

  private get schema() {
    return getActiveSchema();
  }

  private get typedDb() {
    return this.db as unknown as Database;
  }

  async getMonths(
    accountId: string,
    workspaceId: string,
    range: { selected: CalendarMonth; current: CalendarMonth; timeZone: string },
    perf?: PerfCollector
  ): Promise<AccountBalanceHistory> {
    const { accounts } = this.schema;
    const [row] = await this.typedDb
      .select()
      .from(accounts)
      .where(
        and(
          eq(accounts.id, accountId),
          eq(accounts.workspace_id, workspaceId),
          isNull(accounts.deleted_at)
        )
      );
    if (!row) {
      throw new AccountServiceError(ServiceErrorCode.ACCOUNT_NOT_FOUND, 'Account not found', 404);
    }
    const account: BalanceAccount = { ...row, currency: row.currency as Currency };

    return trackQuery('AccountBalanceHistoryService.getMonths', perf, async () => {
      const window = chartWindow(range.selected, range.current);
      const since = startOfMonth(window.first, range.timeZone);
      const until = startOfNextMonth(window.last, range.timeZone);
      const [{ entries, entryBefore }, transactionDays, cashflows] = await Promise.all([
        this.loadEntries(accountId, since, until),
        this.loadTransactionDays(accountId, workspaceId, window),
        account.account_class === 'non_liquid'
          ? this.loadCashflows(accountId, workspaceId, window)
          : Promise.resolve([]),
      ]);
      const months = buildBalanceMonths({
        account,
        timeZone: range.timeZone,
        current: range.current,
        window,
        entries,
        entryBefore,
        flows: [...transactionDays, ...cashflows],
        cardStartOfLastMonth:
          account.type === 'credit_card'
            ? this.cardBalanceBefore(accountId, workspaceId, window.last)
            : undefined,
      });
      return {
        account,
        months,
        firstRecordedDay: getCurrentDateISO(
          range.timeZone,
          (entryBefore ?? entries[0])?.recorded_at ?? account.created_at
        ),
        tracksMoneyMoved: cashflows.length > 0 || transactionDays.some((day) => day.transfers > 0),
      };
    });
  }

  async getMonthEnds(
    accounts: readonly ListedAccount[],
    workspaceId: string,
    range: { last: CalendarMonth; isCurrent: boolean; timeZone: string },
    perf?: PerfCollector
  ): Promise<Map<string, MonthEndBalances>> {
    if (accounts.length === 0) return new Map();
    const last = monthKey(range.last);
    const months = monthRange(addMonths(last, 1 - CHART_MONTHS), last);
    return trackQuery('AccountBalanceHistoryService.getMonthEnds', perf, async () => {
      const recorded = this.loadMonthEndEntries(workspaceId, months, range.timeZone);
      const cardIds = accounts.filter(({ type }) => type === 'credit_card').map(({ id }) => id);
      const cards = runTransaction(this.db, (tx) =>
        cardMonthEnds(tx, workspaceId, cardIds, months)
      );

      return new Map(
        accounts.map((account) => {
          const entries = recorded.get(account.id);
          const card = cards.get(account.id);
          const createdMonth = () =>
            monthOfDate(getCurrentDateISO(range.timeZone, new Date(account.created_at)));
          const knownMonths = [...(entries?.byMonth.keys() ?? []), ...(card?.activeMonths ?? [])];
          const first =
            entries?.before !== undefined ? months[0]! : (knownMonths.sort()[0] ?? createdMonth());

          let balance = entries?.before ?? account.initial_balance ?? account.balance;
          const values: string[] = [];
          months.forEach((month, index) => {
            if (month < first) return;
            balance = card ? card.balances[index]! : (entries?.byMonth.get(month) ?? balance);
            values.push(balance);
          });
          if (range.isCurrent && values.length > 0) values[values.length - 1] = account.balance;
          return [account.id, { lastMonth: range.last, values }] as const;
        })
      );
    });
  }

  private loadMonthEndEntries(workspaceId: string, months: readonly string[], timeZone: string) {
    const { accounts, accountHistory } = this.schema;
    const startOf = (month: string) => getStartOfMonthInTimeZone(month, timeZone).getTime() / 1000;
    const until = startOf(addMonths(months.at(-1)!, 1));
    const slots = months.map(
      (month) => sql`WHEN ${accountHistory.recorded_at} >= ${startOf(month)} THEN ${month}`
    );
    const rows = this.typedDb.all<{
      account_id: string;
      month: string | null;
      balance: string;
    }>(sql`
      SELECT account_id, month, balance FROM (
        SELECT slotted.*, ROW_NUMBER() OVER (
          PARTITION BY account_id, month ORDER BY recorded_at DESC, entry DESC
        ) AS newest
        FROM (
          SELECT ${accountHistory.account_id}, ${accountHistory.balance},
            ${accountHistory.recorded_at}, ${accountHistory}.rowid AS entry,
            CASE ${sql.join(slots.reverse(), sql` `)} END AS month
          FROM ${accounts} a
          JOIN ${accountHistory} ON ${accountHistory.account_id} = a.id
          WHERE a.workspace_id = ${workspaceId} AND a.deleted_at IS NULL
            AND ${accountHistory.recorded_at} < ${until} AND ${isBalanceEntry()}
        ) slotted
      ) WHERE newest = 1`);

    const recorded = new Map<string, { before?: string; byMonth: Map<string, string> }>();
    for (const { account_id, month, balance } of rows) {
      const entries = recorded.get(account_id) ?? { byMonth: new Map<string, string>() };
      recorded.set(account_id, entries);
      if (month === null) entries.before = balance;
      else entries.byMonth.set(month, balance);
    }
    return recorded;
  }

  private cardBalanceBefore(accountId: string, workspaceId: string, month: CalendarMonth) {
    const day = lastDayOfMonth(addMonths(monthKey(month), -1));
    return runTransaction(this.db, (tx) =>
      cardBalancesOnDay(tx, workspaceId, [accountId], day)
    ).get(accountId);
  }

  private async loadEntries(accountId: string, since: Date, until: Date) {
    const { accountHistory } = this.schema;
    const entryColumns = {
      balance: accountHistory.balance,
      recorded_at: accountHistory.recorded_at,
      repeatsBalance:
        sql`${accountHistory.transaction_id} IS NOT NULL AND ${accountHistory.balance_change} IS NULL`.mapWith(
          Boolean
        ),
    };
    const rowOrder = sql`${accountHistory}.rowid`;
    const [entries, [entryBefore = null]] = await Promise.all([
      this.typedDb
        .select(entryColumns)
        .from(accountHistory)
        .where(
          and(
            eq(accountHistory.account_id, accountId),
            isBalanceEntry(),
            gte(accountHistory.recorded_at, since),
            lt(accountHistory.recorded_at, until)
          )
        )
        .orderBy(asc(accountHistory.recorded_at), asc(rowOrder)),
      this.typedDb
        .select(entryColumns)
        .from(accountHistory)
        .where(
          and(
            eq(accountHistory.account_id, accountId),
            isBalanceEntry(),
            lt(accountHistory.recorded_at, since)
          )
        )
        .orderBy(desc(accountHistory.recorded_at), desc(rowOrder))
        .limit(1),
    ]);
    return { entries, entryBefore };
  }

  private async loadTransactionDays(
    accountId: string,
    workspaceId: string,
    window: { first: CalendarMonth; last: CalendarMonth }
  ): Promise<Array<BalanceFlow & { transfers: number }>> {
    const { transactions: tx } = this.schema;
    const sent = moneyCents(tx.amount);
    const received = moneyCents(sql`COALESCE(NULLIF(${tx.to_amount}, ''), ${tx.amount})`);
    const rows = await this.typedDb
      .select({
        date: tx.transaction_date,
        in: sumCents(sql`CASE
          WHEN ${tx.type} = 'income' THEN ${sent}
          WHEN ${tx.type} = 'transfer' AND ${tx.to_account_id} = ${accountId} THEN ${received}
          ELSE 0 END`),
        out: sumCents(
          sql`CASE WHEN ${tx.type} != 'income' AND ${tx.account_id} = ${accountId} THEN ${sent} ELSE 0 END`
        ),
        transfers: sql<number>`SUM(${tx.type} = 'transfer')`,
      })
      .from(tx)
      .where(
        and(
          eq(tx.workspace_id, workspaceId),
          isNull(tx.deleted_at),
          gte(
            tx.transaction_date,
            new Date(`${firstDayOfMonth(monthKey(window.first))}T00:00:00.000Z`)
          ),
          lte(
            tx.transaction_date,
            new Date(`${lastDayOfMonth(monthKey(window.last))}T23:59:59.999Z`)
          ),
          or(eq(tx.account_id, accountId), eq(tx.to_account_id, accountId))
        )
      )
      .groupBy(tx.transaction_date);
    return rows.map((row) => ({
      day: row.date.toISOString().slice(0, 10),
      source: 'transactions',
      in: decimalDivide(String(row.in), CENTS_PER_UNIT),
      out: decimalDivide(String(row.out), CENTS_PER_UNIT),
      transfers: row.transfers,
    }));
  }

  private async loadCashflows(
    accountId: string,
    workspaceId: string,
    window: { first: CalendarMonth; last: CalendarMonth }
  ): Promise<BalanceFlow[]> {
    const { accountCashflows } = this.schema;
    const rows = await this.typedDb
      .select({
        type: accountCashflows.type,
        amount: accountCashflows.amount,
        date: accountCashflows.flow_date,
      })
      .from(accountCashflows)
      .where(
        and(
          eq(accountCashflows.workspace_id, workspaceId),
          eq(accountCashflows.account_id, accountId),
          inArray(accountCashflows.type, ['contribution', 'withdrawal']),
          gte(accountCashflows.flow_date, firstDayOfMonth(monthKey(window.first))),
          lte(accountCashflows.flow_date, lastDayOfMonth(monthKey(window.last)))
        )
      );
    return rows.map((row) => ({
      day: row.date,
      source: 'cashflows',
      in: row.type === 'contribution' ? row.amount : 0,
      out: row.type === 'withdrawal' ? row.amount : 0,
    }));
  }
}
