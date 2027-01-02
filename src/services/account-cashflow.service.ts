import { and, asc, eq, gte, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type Decimal from 'decimal.js';
import { nanoid } from 'nanoid';
import { type Database, type IDatabase, getActiveSchema } from '@/db';
import { CacheTags, invalidateTags } from '@/lib/cache';
import type { Currency } from '@/lib/constants/currency';
import {
  ASSET_CLASSES,
  createAccountCashflowSchema,
  type AccountCashflow,
  type AccountPerformance,
  type AssetClass,
  type AssetClassPerformance,
  type CreateAccountCashflowInput,
  type InvestmentPerformanceResponse,
} from '@/lib/contracts/fire-analytics';
import { assetClassOf } from '@/lib/finance/asset-class';
import {
  XIRR_PERCENT_DECIMALS,
  ZERO,
  moneyString,
  percentString,
  toDecimal,
} from '@/lib/finance/money';
import { applyRate } from '@/lib/finance/fx';
import { monthOfDate } from '@/lib/finance/months';
import {
  computePerformance,
  type InvestmentFlow,
  type InvestmentPerformance,
} from '@/lib/finance/performance';
import type { AccountType } from '@/lib/types/account';
import { getCurrentDateISO } from '@/lib/utils/date';
import { normalizeAmount } from '@/lib/validation/amount';
import { receivedAmount } from '@/lib/finance/exchange';
import { parseInput } from './base/parse-input';
import { ExchangeRateService, type FxConverter } from './exchange-rate.service';
import { AnalyticsServiceError, ServiceErrorCode } from './service-errors';
import { WorkspaceMetaService } from './workspace-meta.service';

type AccountCashflowRow = typeof import('@/db').accountCashflows.$inferSelect;

const INVESTMENT_ACCOUNT_CLASS = 'non_liquid';

function toContract(row: AccountCashflowRow): AccountCashflow {
  return {
    id: row.id,
    account_id: row.account_id,
    type: row.type,
    amount: row.amount,
    currency: row.currency as Currency,
    date: row.flow_date,
    notes: row.notes,
  };
}

/** Transaction dates are stored as UTC midnight of the workspace calendar day. */
function isoDay(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function groupBy<T>(items: readonly T[], keysOf: (item: T) => string[]): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    for (const key of keysOf(item)) {
      const group = groups.get(key);
      if (group) group.push(item);
      else groups.set(key, [item]);
    }
  }
  return groups;
}

function serializePerformance(performance: InvestmentPerformance, currency: Currency) {
  return {
    net_invested: moneyString(performance.net_invested, currency),
    current_value: moneyString(performance.current_value, currency),
    unrealized_gain:
      performance.unrealized_gain === null
        ? null
        : moneyString(performance.unrealized_gain, currency),
    unrealized_gain_pct:
      performance.unrealized_gain_pct === null
        ? null
        : percentString(performance.unrealized_gain_pct),
    xirr_pct:
      performance.xirr.status === 'ok'
        ? percentString(performance.xirr.rate.times(100), XIRR_PERCENT_DECIMALS)
        : null,
    xirr_status: performance.xirr.status,
  };
}

/**
 * Cost basis and returns for investment accounts, from the opening balance, transfers in and
 * out, and `account_cashflows` rows. Details: ADR 016, Cost basis and XIRR.
 */
export class AccountCashflowService {
  private meta: WorkspaceMetaService;
  private exchangeRates: ExchangeRateService;

  constructor(private db: IDatabase) {
    this.meta = new WorkspaceMetaService(db);
    this.exchangeRates = new ExchangeRateService(db);
  }

  private get schema() {
    return getActiveSchema();
  }

  private get typedDb() {
    return this.db as unknown as Database;
  }

  private async findAccount(workspaceId: string, accountId: string) {
    const { accounts } = this.schema;
    const [account] = await this.typedDb
      .select({ id: accounts.id, currency: accounts.currency })
      .from(accounts)
      .where(
        and(
          eq(accounts.id, accountId),
          eq(accounts.workspace_id, workspaceId),
          isNull(accounts.deleted_at)
        )
      );
    return account;
  }

  /** True when a transfer on the same day already moved this amount the same way on the account. */
  private async duplicatesTransfer(
    workspaceId: string,
    accountId: string,
    flow: Pick<CreateAccountCashflowInput, 'type' | 'amount' | 'date'>
  ): Promise<boolean> {
    if (flow.type === 'valuation') return false;
    const { transactions } = this.schema;
    const side =
      flow.type === 'contribution' ? transactions.to_account_id : transactions.account_id;
    const sameDay = await this.typedDb
      .select({ amount: transactions.amount, to_amount: transactions.to_amount })
      .from(transactions)
      .where(
        and(
          eq(transactions.workspace_id, workspaceId),
          eq(transactions.type, 'transfer'),
          eq(side, accountId),
          gte(transactions.transaction_date, new Date(`${flow.date}T00:00:00.000Z`)),
          lte(transactions.transaction_date, new Date(`${flow.date}T23:59:59.999Z`)),
          isNull(transactions.deleted_at)
        )
      );
    const amount = toDecimal(flow.amount);
    return sameDay.some((transfer) =>
      toDecimal(flow.type === 'contribution' ? receivedAmount(transfer) : transfer.amount).equals(
        amount
      )
    );
  }

  /** Record a contribution, withdrawal or valuation that no transfer transaction covers. */
  async create(
    workspaceId: string,
    userId: string,
    input: CreateAccountCashflowInput
  ): Promise<AccountCashflow> {
    const valid = parseInput(createAccountCashflowSchema, input);
    const account = await this.findAccount(workspaceId, valid.account_id);
    if (!account) {
      throw new AnalyticsServiceError(ServiceErrorCode.ACCOUNT_NOT_FOUND, 'Account not found', 404);
    }
    if (valid.currency && valid.currency !== account.currency) {
      throw new AnalyticsServiceError(
        ServiceErrorCode.VALIDATION_ERROR,
        `Currency must match the account currency (${account.currency})`
      );
    }
    const today = await this.meta.getWorkspaceToday(workspaceId);
    if (valid.date > today) {
      throw new AnalyticsServiceError(
        ServiceErrorCode.VALIDATION_ERROR,
        'Date cannot be in the future'
      );
    }

    if (await this.duplicatesTransfer(workspaceId, account.id, valid)) {
      throw new AnalyticsServiceError(
        ServiceErrorCode.CONFLICT,
        'A transfer of the same amount on this account and day is already counted. Recording it here would count it twice.',
        409
      );
    }

    const [row] = await this.typedDb
      .insert(this.schema.accountCashflows)
      .values({
        id: nanoid(),
        workspace_id: workspaceId,
        account_id: account.id,
        created_by_user_id: userId,
        type: valid.type,
        amount: normalizeAmount(valid.amount),
        currency: account.currency,
        flow_date: valid.date,
        notes: valid.notes ?? null,
      })
      .returning();
    await invalidateTags([CacheTags.workspace(workspaceId)]);
    return toContract(row!);
  }

  /** Ledger rows of one account, oldest first. Throws a 404 for an account outside the workspace. */
  async list(workspaceId: string, accountId: string): Promise<AccountCashflow[]> {
    if (!(await this.findAccount(workspaceId, accountId))) {
      throw new AnalyticsServiceError(ServiceErrorCode.ACCOUNT_NOT_FOUND, 'Account not found', 404);
    }
    const { accountCashflows } = this.schema;
    const rows = await this.typedDb
      .select()
      .from(accountCashflows)
      .where(
        and(
          eq(accountCashflows.workspace_id, workspaceId),
          eq(accountCashflows.account_id, accountId)
        )
      )
      .orderBy(asc(accountCashflows.flow_date), asc(accountCashflows.created_at));
    return rows.map(toContract);
  }

  /** Returns false when the row does not exist in this workspace, or not on `accountId` when given. */
  async delete(workspaceId: string, id: string, accountId?: string): Promise<boolean> {
    const { accountCashflows } = this.schema;
    const deleted = await this.typedDb
      .delete(accountCashflows)
      .where(
        and(
          eq(accountCashflows.id, id),
          eq(accountCashflows.workspace_id, workspaceId),
          accountId === undefined ? undefined : eq(accountCashflows.account_id, accountId)
        )
      )
      .returning({ id: accountCashflows.id });
    if (deleted.length > 0) await invalidateTags([CacheTags.workspace(workspaceId)]);
    return deleted.length > 0;
  }

  /** Net invested capital, unrealized gain and XIRR per investment account and asset class. */
  async getPerformance(
    workspaceId: string,
    now: Date = new Date()
  ): Promise<InvestmentPerformanceResponse> {
    const [timeZone, converter] = await Promise.all([
      this.meta.getTimezone(workspaceId),
      this.exchangeRates.getConverter(workspaceId),
    ]);
    const today = getCurrentDateISO(timeZone, now);
    return this.buildPerformance(workspaceId, { today, timeZone, converter });
  }

  async getAccountPerformance(
    workspaceId: string,
    accountId: string,
    now: Date = new Date()
  ): Promise<AccountPerformance | null> {
    const [timeZone, converter] = await Promise.all([
      this.meta.getTimezone(workspaceId),
      this.exchangeRates.getConverter(workspaceId),
    ]);
    const performance = await this.buildPerformance(workspaceId, {
      today: getCurrentDateISO(timeZone, now),
      timeZone,
      converter,
      accountId,
    });
    return performance.accounts[0] ?? null;
  }

  async buildPerformance(
    workspaceId: string,
    context: { today: string; timeZone: string; converter: FxConverter; accountId?: string }
  ): Promise<InvestmentPerformanceResponse> {
    const { today, timeZone, converter, accountId } = context;
    // Instants (an account's opening, its last balance update) fall on the workspace's day
    const workspaceDay = (instant: Date) => getCurrentDateISO(timeZone, instant);
    const primary = converter.primary;
    const { accounts, accountHistory, accountCashflows, transactions } = this.schema;

    const investmentAccounts = await this.typedDb
      .select({
        id: accounts.id,
        name: accounts.name,
        type: accounts.type,
        currency: accounts.currency,
        balance: accounts.balance,
        initial_balance: accounts.initial_balance,
        last_updated: accounts.last_updated,
        created_at: accounts.created_at,
        opened_at: sql<
          number | null
        >`(SELECT MIN(${accountHistory.recorded_at}) FROM ${accountHistory} WHERE ${accountHistory.account_id} = ${accounts.id})`,
      })
      .from(accounts)
      .where(
        and(
          eq(accounts.workspace_id, workspaceId),
          eq(accounts.account_class, INVESTMENT_ACCOUNT_CLASS),
          eq(accounts.status, 'active'),
          isNull(accounts.deleted_at),
          accountId === undefined ? undefined : eq(accounts.id, accountId)
        )
      )
      .orderBy(asc(accounts.name));
    if (investmentAccounts.length === 0) {
      return {
        as_of: today,
        currency: primary,
        accounts: [],
        account_rows_withheld: false,
        asset_classes: [],
        missing_fx: [],
      };
    }

    const accountIds = investmentAccounts.map((account) => account.id);
    const [ledger, transfers] = await Promise.all([
      this.typedDb
        .select()
        .from(accountCashflows)
        .where(
          and(
            eq(accountCashflows.workspace_id, workspaceId),
            inArray(accountCashflows.account_id, accountIds)
          )
        ),
      this.typedDb
        .select({
          from_account_id: transactions.account_id,
          to_account_id: transactions.to_account_id,
          amount: transactions.amount,
          to_amount: transactions.to_amount,
          transaction_date: transactions.transaction_date,
        })
        .from(transactions)
        .where(
          and(
            eq(transactions.workspace_id, workspaceId),
            eq(transactions.type, 'transfer'),
            isNull(transactions.deleted_at),
            or(
              inArray(transactions.account_id, accountIds),
              inArray(transactions.to_account_id, accountIds)
            )
          )
        ),
    ]);

    const transfersByAccount = groupBy(transfers, (transfer) =>
      [transfer.from_account_id, transfer.to_account_id].filter(
        (id, index, ids): id is string => id !== null && ids.indexOf(id) === index
      )
    );
    const ledgerByAccount = groupBy(ledger, (row) => [row.account_id]);

    const perClass = new Map<
      AssetClass,
      {
        flows: InvestmentFlow[];
        value: Decimal;
        account_count: number;
        accounts_without_flows: number;
      }
    >();
    const missing = new Set<Currency>();
    const accountRows: AccountPerformance[] = [];

    for (const account of investmentAccounts) {
      const assetClass = assetClassOf(account.type as AccountType);
      if (assetClass === 'debt') continue;
      const currency = account.currency as Currency;
      const flows: InvestmentFlow[] = [];
      let flowsRecorded = false;

      const opening = toDecimal(account.initial_balance ?? '0');
      if (opening.greaterThan(0)) {
        const openedAt =
          account.opened_at === null ? account.created_at : new Date(account.opened_at * 1000);
        flows.push({ date: workspaceDay(openedAt), type: 'contribution', amount: opening });
      }
      for (const transfer of transfersByAccount.get(account.id) ?? []) {
        const date = isoDay(transfer.transaction_date);
        if (transfer.to_account_id === account.id) {
          flows.push({ date, type: 'contribution', amount: receivedAmount(transfer) });
          flowsRecorded = true;
        }
        if (transfer.from_account_id === account.id) {
          flows.push({ date, type: 'withdrawal', amount: transfer.amount });
          flowsRecorded = true;
        }
      }

      let value = toDecimal(account.balance);
      let valueDate = workspaceDay(account.last_updated);
      for (const row of ledgerByAccount.get(account.id) ?? []) {
        if (row.type === 'valuation') {
          if (row.flow_date > valueDate) {
            value = toDecimal(row.amount);
            valueDate = row.flow_date;
          }
        } else {
          flows.push({ date: row.flow_date, type: row.type, amount: row.amount });
          flowsRecorded = true;
        }
      }

      accountRows.push({
        account_id: account.id,
        name: account.name,
        type: account.type,
        asset_class: assetClass,
        currency,
        flows_recorded: flowsRecorded,
        ...serializePerformance(
          computePerformance(flows, value, today, { flowsRecorded }),
          currency
        ),
      });

      const latest = converter.latestFor(currency, monthOfDate(today));
      const converted: InvestmentFlow[] = [];
      let convertible = latest !== null;
      for (const flow of flows) {
        const rate = converter.rateFor(currency, monthOfDate(flow.date));
        if (!rate) {
          convertible = false;
          break;
        }
        converted.push({ ...flow, amount: applyRate(flow.amount, rate) });
      }
      if (!convertible || !latest) {
        missing.add(currency);
        continue;
      }
      const classTotals = perClass.get(assetClass) ?? {
        flows: [],
        value: ZERO,
        account_count: 0,
        accounts_without_flows: 0,
      };
      perClass.set(assetClass, classTotals);
      classTotals.flows.push(...converted);
      classTotals.value = classTotals.value.plus(applyRate(value, latest));
      classTotals.account_count += 1;
      if (!flowsRecorded && (opening.greaterThan(0) || !value.isZero())) {
        classTotals.accounts_without_flows += 1;
      }
    }

    const classRows: AssetClassPerformance[] = ASSET_CLASSES.filter((assetClass) =>
      perClass.has(assetClass)
    ).map((assetClass) => {
      const totals = perClass.get(assetClass)!;
      return {
        asset_class: assetClass,
        account_count: totals.account_count,
        accounts_without_flows: totals.accounts_without_flows,
        ...serializePerformance(
          computePerformance(totals.flows, totals.value, today, {
            flowsRecorded: totals.accounts_without_flows === 0,
          }),
          primary
        ),
      };
    });

    return {
      as_of: today,
      currency: primary,
      accounts: accountRows,
      account_rows_withheld: false,
      asset_classes: classRows,
      missing_fx: [...missing].sort(),
    };
  }
}
