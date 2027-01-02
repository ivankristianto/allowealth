import { and, asc, between, eq, gte, inArray, isNull, lte, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type Decimal from 'decimal.js';
import { nanoid } from 'nanoid';
import { safeParse } from 'valibot';
import {
  type Database,
  type DbTransaction,
  type IDatabase,
  getActiveSchema,
  runTransaction,
} from '@/db';
import type { BondTerms } from '@/lib/accounts/bond-values';
import { CacheTags, invalidateTags } from '@/lib/cache';
import type { Currency } from '@/lib/constants/currency';
import { INSTRUMENT_GROUPS } from '@/lib/constants/schedule';
import { WORKSPACE_META_KEYS } from '@/lib/constants/workspace-meta-keys';
import {
  SCHEDULE_SETTINGS_DEFAULTS,
  createRateStepSchema,
  linkReceiptSchema,
  recordPaymentSchema,
  scheduleSettingsSchema,
  setOverrideSchema,
  updateScheduleSettingsSchema,
  upsertScheduleSchema,
  type AccountSchedule,
  type AccountScheduleDetail,
  type CreateRateStepInput,
  type ExpenseScheduleResponse,
  type ExpenseScheduleRow,
  type LinkReceiptInput,
  type MonthPaymentsResponse,
  type NextHoldingPayment,
  type NextHoldingPaymentsResponse,
  type ScheduleFrequency,
  type OpenPayment,
  type OpenPaymentsResponse,
  type PaymentFormChoices,
  type RecordPaymentInput,
  type RecordedPayment,
  type RateStep,
  type ReceiptCandidate,
  type ReceiptIssue,
  type ReceivedPayment,
  type ScheduleCell,
  type ScheduleHolding,
  type ScheduleMonthRange,
  type ScheduleOverride,
  type ScheduleRealizedRow,
  type ScheduleSettings,
  type ScheduleTotalsRow,
  type ScheduleYearResponse,
  type SetOverrideInput,
  type UpdateScheduleSettingsInput,
  type UpsertScheduleInput,
} from '@/lib/contracts/schedule';
import { type PerfCollector, trackQuery } from '@/lib/perf';
import { countsTowardBurn } from '@/lib/fire/category-intent';

import { ZERO, moneyString, rateString, roundMoney, toDecimal } from '@/lib/finance/money';
import {
  addMonths,
  isMonthKey,
  lastDayOfMonth,
  monthOfDate,
  monthRange,
} from '@/lib/finance/months';
import {
  buildHoldingYear,
  computePayments,
  estimatePaymentDate,
  incomeOnPrice,
  isBeforeRecords,
  isMonthClosed,
  lastHeldDate,
  paymentDayBasis,
  type RecordedMonths,
} from '@/lib/finance/schedule';
import { calculateDueDate, shouldGenerateOccurrence } from '@/lib/utils/recurring-dates';
import { RECURRING_LOOKAHEAD_MONTHS } from '@/lib/recurring/lookahead';
import { groupPayoutAccounts } from '@/lib/schedule/payout-accounts';
import { assertCategoriesAllowed, assertOwnTransaction } from '@/lib/token-write-limits';
import { normalizeAmount } from '@/lib/validation/amount';
import { sumExactMoneyCents } from './base/money-sql';
import { parseInput } from './base/parse-input';
import { ExchangeRateService, type FxConverter } from './exchange-rate.service';
import { ScheduleServiceError, ServiceErrorCode } from './service-errors';
import { TransactionService, type PreparedTransaction } from './transaction.service';
import { WorkspaceMetaService } from './workspace-meta.service';

type ScheduleRow = typeof import('@/db').accountSchedules.$inferSelect;

export interface PreparedPayment {
  workspaceId: string;
  userId: string;
  transaction: PreparedTransaction;
  capitalGainCategoryIds: readonly string[];
  recorded: RecordedPayment;
}

interface FutureFx {
  currency: Currency;
  rate: Decimal;
  /** The stored month the rate came from; null for the workspace default. */
  month: string | null;
  source: 'latest_month_end' | 'workspace_default';
}

/** Whether a month's paying cells, across the shown holdings, are all received, some, or none. */
function monthReceipts(
  holdings: readonly ScheduleHolding[],
  index: number
): 'all' | 'some' | 'none' {
  let received = 0;
  let awaited = 0;
  for (const holding of holdings) {
    const cell = holding.cells[index];
    if (!cell || cell.amount === null) continue;
    if (cell.basis === 'received') received += 1;
    else if (cell.basis === 'missed' || toDecimal(cell.amount).greaterThan(0)) awaited += 1;
  }
  if (received === 0) return 'none';
  return awaited === 0 ? 'all' : 'some';
}

function toSchedule(row: ScheduleRow): AccountSchedule {
  return {
    account_id: row.account_id,
    instrument_group: row.instrument_group,
    principal: row.principal,
    coupon_rate_pct: row.coupon_rate_pct,
    frequency: row.frequency,
    first_payment_date: row.first_payment_date,
    purchase_date: row.purchase_date,
    maturity_date: row.maturity_date,
    disposed_on: row.disposed_on,
    purchase_price: row.purchase_price,
    payout_account_id: row.payout_account_id,
  };
}

/** The one account a holding's counted receipts landed in, when there is exactly one. */
function payoutSuggestion(
  landed: Set<string> | undefined,
  names: Map<string, string>
): ScheduleHolding['payout_suggestion'] {
  if (landed?.size !== 1) return null;
  const [id] = landed;
  return { id: id!, name: names.get(id!) ?? id! };
}

function serializeFutureFx(future: FutureFx | null): ScheduleYearResponse['future_fx'] {
  if (!future) return null;
  return {
    currency: future.currency,
    rate: rateString(future.rate),
    month: future.month,
    source: future.source,
  };
}

const LINK_REFUSALS: Readonly<Record<ReceiptIssue, string>> = {
  not_income: 'Only an income transaction in a passive category can be linked to a holding',
  not_passive: 'Only an income transaction in a passive category can be linked to a holding',
  capital_gain:
    'A transaction in a capital gain category counts under gains, so it cannot be linked as a receipt',
  currency: "The receipt must be in the holding's currency",
};

function yearMonths(year: number): string[] {
  return Array.from({ length: 12 }, (_, index) => addMonths(`${year}-01`, index));
}

function emptyTotals(): Decimal[] {
  return Array.from({ length: 12 }, () => ZERO);
}

function totalsRow(months: readonly Decimal[], currency: Currency): ScheduleTotalsRow {
  return {
    months: months.map((value) => moneyString(value, currency)),
    total: moneyString(
      months.reduce((sum, value) => sum.plus(value), ZERO),
      currency
    ),
  };
}

const NEXT_PAYMENT_MAX_MONTHS = 600;

/**
 * The last month to search for each holding's next payment: the latest month a schedule names,
 * at least a year out (a coupon with no end date pays within a year), at most 50 years out.
 */
function nextPaymentWindowEnd(current: string, lastPayment: string | null): string {
  const floor = addMonths(current, 12);
  const cap = addMonths(current, NEXT_PAYMENT_MAX_MONTHS);
  if (lastPayment === null || lastPayment < floor) return floor;
  return lastPayment > cap ? cap : lastPayment;
}

/**
 * Investment schedules: coupon terms per holding account, hand edits, rate changes and the
 * links from income transactions to the holding that paid them. Nothing computed is stored;
 * `getYear` runs the schedule math on every read.
 */
export class ScheduleService {
  private meta: WorkspaceMetaService;
  private exchangeRates: ExchangeRateService;
  private transactions: TransactionService;

  constructor(
    private db: IDatabase,
    transactionService?: TransactionService
  ) {
    this.meta = new WorkspaceMetaService(db);
    this.exchangeRates = new ExchangeRateService(db);
    this.transactions = transactionService ?? new TransactionService(db);
  }

  private get schema() {
    return getActiveSchema();
  }

  private get typedDb() {
    return this.db as unknown as Database;
  }

  private async requireAccount(workspaceId: string, accountId: string) {
    const { accounts } = this.schema;
    const [account] = await this.typedDb
      .select({
        id: accounts.id,
        currency: accounts.currency,
        owner_id: accounts.created_by_user_id,
      })
      .from(accounts)
      .where(
        and(
          eq(accounts.id, accountId),
          eq(accounts.workspace_id, workspaceId),
          isNull(accounts.deleted_at)
        )
      );
    if (!account) {
      throw new ScheduleServiceError(ServiceErrorCode.ACCOUNT_NOT_FOUND, 'Account not found', 404);
    }
    return account;
  }

  private async findSchedule(workspaceId: string, accountId: string) {
    const { accountSchedules } = this.schema;
    const [row] = await this.typedDb
      .select()
      .from(accountSchedules)
      .where(
        and(
          eq(accountSchedules.account_id, accountId),
          eq(accountSchedules.workspace_id, workspaceId)
        )
      );
    return row;
  }

  private async requireSchedule(workspaceId: string, accountId: string) {
    await this.requireAccount(workspaceId, accountId);
    const row = await this.findSchedule(workspaceId, accountId);
    if (!row) {
      throw new ScheduleServiceError(
        ServiceErrorCode.NOT_FOUND,
        'This account has no schedule',
        404
      );
    }
    return row;
  }

  private touch(workspaceId: string) {
    return invalidateTags([CacheTags.workspace(workspaceId)]);
  }

  // -------------------------------------------------------------------------
  // -------------------------------------------------------------------------

  async getSettings(workspaceId: string): Promise<ScheduleSettings> {
    const defaults: ScheduleSettings = { capital_gain_category_ids: [] };
    const stored = await this.meta.get(workspaceId, WORKSPACE_META_KEYS.SCHEDULE_SETTINGS);
    if (!stored) return defaults;
    let parsed: unknown;
    try {
      parsed = JSON.parse(stored);
    } catch {
      return defaults;
    }
    const result = safeParse(scheduleSettingsSchema, {
      ...SCHEDULE_SETTINGS_DEFAULTS,
      ...(parsed as object),
    });
    return result.success ? result.output : defaults;
  }

  async updateSettings(
    workspaceId: string,
    patch: UpdateScheduleSettingsInput
  ): Promise<ScheduleSettings> {
    const valid = parseInput(updateScheduleSettingsSchema, patch);
    const current = await this.getSettings(workspaceId);
    const next = parseInput(scheduleSettingsSchema, {
      ...current,
      ...Object.fromEntries(Object.entries(valid).filter(([, value]) => value !== undefined)),
    });

    if (next.capital_gain_category_ids.length > 0) {
      const { categories } = this.schema;
      const found = await this.typedDb
        .select({ id: categories.id })
        .from(categories)
        .where(
          and(
            eq(categories.workspace_id, workspaceId),
            eq(categories.type, 'income'),
            inArray(categories.id, next.capital_gain_category_ids)
          )
        );
      if (found.length !== new Set(next.capital_gain_category_ids).size) {
        throw new ScheduleServiceError(
          ServiceErrorCode.CATEGORY_NOT_FOUND,
          'Every capital gain category must be an income category of this workspace',
          404
        );
      }
    }

    await this.meta.set(workspaceId, WORKSPACE_META_KEYS.SCHEDULE_SETTINGS, JSON.stringify(next));
    await this.touch(workspaceId);
    return next;
  }

  // -------------------------------------------------------------------------
  // -------------------------------------------------------------------------

  /** The schedule of one account with its hand edits and rate changes. */
  async getDetail(workspaceId: string, accountId: string): Promise<AccountScheduleDetail> {
    await this.requireAccount(workspaceId, accountId);
    const { accountScheduleOverrides, accountRateSteps } = this.schema;
    const [schedule, overrides, steps] = await Promise.all([
      this.findSchedule(workspaceId, accountId),
      this.typedDb
        .select()
        .from(accountScheduleOverrides)
        .where(
          and(
            eq(accountScheduleOverrides.workspace_id, workspaceId),
            eq(accountScheduleOverrides.account_id, accountId)
          )
        )
        .orderBy(asc(accountScheduleOverrides.month)),
      this.typedDb
        .select()
        .from(accountRateSteps)
        .where(
          and(
            eq(accountRateSteps.workspace_id, workspaceId),
            eq(accountRateSteps.account_id, accountId)
          )
        )
        .orderBy(asc(accountRateSteps.effective_from)),
    ]);
    return {
      schedule: schedule ? toSchedule(schedule) : null,
      overrides: overrides.map((row): ScheduleOverride => ({
        month: row.month,
        amount: row.amount,
        note: row.note,
      })),
      rate_steps: steps.map((row): RateStep => ({
        id: row.id,
        effective_from: row.effective_from,
        rate_pct: row.rate_pct,
      })),
    };
  }

  /** Create or replace the schedule of an account. Hand edits and receipt links are kept. */
  async upsert(
    workspaceId: string,
    userId: string,
    accountId: string,
    input: UpsertScheduleInput
  ): Promise<AccountSchedule> {
    const valid = parseInput(upsertScheduleSchema, input);
    const account = await this.requireAccount(workspaceId, accountId);
    if (valid.payout_account_id) {
      await this.checkPayoutAccount(
        workspaceId,
        accountId,
        account.currency,
        valid.payout_account_id
      );
    }

    const terms = {
      instrument_group: valid.instrument_group,
      principal: normalizeAmount(valid.principal),
      coupon_rate_pct: valid.frequency === 'manual' ? null : (valid.coupon_rate_pct ?? null),
      frequency: valid.frequency,
      first_payment_date: valid.first_payment_date ?? null,
      purchase_date: valid.purchase_date,
      maturity_date: valid.maturity_date ?? null,
      disposed_on: valid.disposed_on ?? null,
      purchase_price: valid.purchase_price ? normalizeAmount(valid.purchase_price) : null,
      ...(valid.payout_account_id === undefined
        ? {}
        : { payout_account_id: valid.payout_account_id }),
    };
    const { accountSchedules } = this.schema;
    const [row] = await this.typedDb
      .insert(accountSchedules)
      .values({
        account_id: accountId,
        workspace_id: workspaceId,
        created_by_user_id: userId,
        ...terms,
      })
      .onConflictDoUpdate({
        target: accountSchedules.account_id,
        set: { ...terms, updated_at: new Date() },
      })
      .returning();
    await this.touch(workspaceId);
    return toSchedule(row!);
  }

  /**
   * A payout account is an open asset account of the workspace in the holding's currency. One
   * already stored stays acceptable after it closes, so the other terms can still be edited.
   */
  async checkPayoutAccount(
    workspaceId: string,
    holdingId: string,
    currency: string,
    payoutId: string
  ): Promise<void> {
    const { accounts } = this.schema;
    const [payout] = await this.typedDb
      .select({
        currency: accounts.currency,
        account_class: accounts.account_class,
        status: accounts.status,
      })
      .from(accounts)
      .where(
        and(
          eq(accounts.id, payoutId),
          eq(accounts.workspace_id, workspaceId),
          isNull(accounts.deleted_at)
        )
      );
    const refuse = (message: string) => {
      throw new ScheduleServiceError(ServiceErrorCode.VALIDATION_ERROR, message, 400);
    };
    if (!payout) return refuse('The payout account was not found');
    if (payout.account_class === 'debt') return refuse('Payments cannot land in a debt account');
    if (payout.currency !== currency) {
      return refuse(`The payout account must be in ${currency}, like the holding`);
    }
    if (payout.status === 'closed') {
      const stored = await this.findSchedule(workspaceId, holdingId);
      if (stored?.payout_account_id !== payoutId) refuse('The payout account is closed');
    }
  }

  /** Remove a schedule with its hand edits, rate changes and receipt links. */
  async remove(workspaceId: string, accountId: string): Promise<boolean> {
    const { accountSchedules, accountScheduleOverrides, accountRateSteps, scheduleReceipts } =
      this.schema;
    if (!(await this.findSchedule(workspaceId, accountId))) return false;
    const tables = [accountScheduleOverrides, accountRateSteps, scheduleReceipts, accountSchedules];
    runTransaction(this.db, (tx) => {
      for (const table of tables) {
        tx.delete(table)
          .where(and(eq(table.workspace_id, workspaceId), eq(table.account_id, accountId)))
          .run();
      }
    });
    await this.touch(workspaceId);
    return true;
  }

  async setOverride(
    workspaceId: string,
    userId: string,
    accountId: string,
    month: string,
    input: SetOverrideInput
  ): Promise<ScheduleOverride> {
    const valid = parseInput(setOverrideSchema, input);
    if (!isMonthKey(month)) {
      throw new ScheduleServiceError(ServiceErrorCode.VALIDATION_ERROR, 'Month must be YYYY-MM');
    }
    await this.requireSchedule(workspaceId, accountId);

    const { accountScheduleOverrides } = this.schema;
    const values = { amount: normalizeAmount(valid.amount), note: valid.note ?? null };
    const [row] = await this.typedDb
      .insert(accountScheduleOverrides)
      .values({
        id: nanoid(),
        workspace_id: workspaceId,
        account_id: accountId,
        created_by_user_id: userId,
        month,
        ...values,
      })
      .onConflictDoUpdate({
        target: [accountScheduleOverrides.account_id, accountScheduleOverrides.month],
        set: { ...values, updated_at: new Date() },
      })
      .returning();
    await this.touch(workspaceId);
    return { month: row!.month, amount: row!.amount, note: row!.note };
  }

  /** Back to the computed amount. False when the month had no hand edit in this workspace. */
  async clearOverride(workspaceId: string, accountId: string, month: string): Promise<boolean> {
    const { accountScheduleOverrides } = this.schema;
    const deleted = await this.typedDb
      .delete(accountScheduleOverrides)
      .where(
        and(
          eq(accountScheduleOverrides.workspace_id, workspaceId),
          eq(accountScheduleOverrides.account_id, accountId),
          eq(accountScheduleOverrides.month, month)
        )
      )
      .returning({ id: accountScheduleOverrides.id });
    if (deleted.length > 0) await this.touch(workspaceId);
    return deleted.length > 0;
  }

  async addRateStep(
    workspaceId: string,
    accountId: string,
    input: CreateRateStepInput
  ): Promise<RateStep> {
    const valid = parseInput(createRateStepSchema, input);
    await this.requireSchedule(workspaceId, accountId);

    const { accountRateSteps } = this.schema;
    const [row] = await this.typedDb
      .insert(accountRateSteps)
      .values({
        id: nanoid(),
        workspace_id: workspaceId,
        account_id: accountId,
        effective_from: valid.effective_from,
        rate_pct: valid.rate_pct,
      })
      .onConflictDoUpdate({
        target: [accountRateSteps.account_id, accountRateSteps.effective_from],
        set: { rate_pct: valid.rate_pct, updated_at: new Date() },
      })
      .returning();
    await this.touch(workspaceId);
    return { id: row!.id, effective_from: row!.effective_from, rate_pct: row!.rate_pct };
  }

  async deleteRateStep(workspaceId: string, accountId: string, stepId: string): Promise<boolean> {
    const { accountRateSteps } = this.schema;
    const deleted = await this.typedDb
      .delete(accountRateSteps)
      .where(
        and(
          eq(accountRateSteps.id, stepId),
          eq(accountRateSteps.workspace_id, workspaceId),
          eq(accountRateSteps.account_id, accountId)
        )
      )
      .returning({ id: accountRateSteps.id });
    if (deleted.length > 0) await this.touch(workspaceId);
    return deleted.length > 0;
  }

  // -------------------------------------------------------------------------
  // Receipts
  // -------------------------------------------------------------------------

  /** The account a receipt is linked to, joined beside the account the money landed in. */
  private get holdingAccounts() {
    return alias(this.schema.accounts, 'holding_account');
  }

  /**
   * 1 while a transaction still counts as a receipt of its holding: income, in a passive category
   * that is not a capital gain one, in the holding's currency. Needs `holdingAccounts` joined.
   */
  private countsAsReceipt(gainCategoryIds: readonly string[]): SQL<number> {
    const { transactions, categories } = this.schema;
    const holding = this.holdingAccounts;
    const isGain =
      gainCategoryIds.length === 0
        ? sql`0`
        : sql`${categories.id} IN (${sql.join(
            gainCategoryIds.map((id) => sql`${id}`),
            sql`, `
          )})`;
    return sql<number>`CASE WHEN ${transactions.type} = 'income'
      AND ${categories.income_source_type} = 'passive'
      AND ${transactions.currency} = ${holding.currency}
      AND NOT (${isGain}) THEN 1 ELSE 0 END`;
  }

  private receiptIssue(
    row: { type: string; currency: string; source_type: string | null; category_id: string | null },
    holdingCurrency: string,
    gainCategoryIds: readonly string[]
  ): ReceiptIssue | null {
    if (row.type !== 'income') return 'not_income';
    if (row.category_id !== null && gainCategoryIds.includes(row.category_id))
      return 'capital_gain';
    if (row.source_type !== 'passive') return 'not_passive';
    if (row.currency !== holdingCurrency) return 'currency';
    return null;
  }

  /**
   * Transactions that can pay `month` of a holding: free passive income in its currency dated in
   * that month or the one after (a late payment), plus everything already linked to that month.
   * Money outside the accounts the holding pays into (stored, else learned from links, else any
   * account of its owner) is flagged `elsewhere`.
   */
  async listReceiptCandidates(
    workspaceId: string,
    accountId: string,
    month: string
  ): Promise<ReceiptCandidate[]> {
    const account = await this.requireAccount(workspaceId, accountId);
    const schedule = await this.requireSchedule(workspaceId, accountId);
    const { capital_gain_category_ids: gainIds } = await this.getSettings(workspaceId);
    const { transactions, categories, accounts, scheduleReceipts } = this.schema;
    const nextMonth = addMonths(month, 1);
    const nextMonthDue = await this.expectsPayment(
      workspaceId,
      schedule,
      account.currency,
      nextMonth
    );

    const payoutAccounts = schedule.payout_account_id
      ? new Set([schedule.payout_account_id])
      : ((await this.learnedPayoutAccounts(workspaceId, gainIds, accountId)).get(accountId) ??
        new Set<string>());
    const rows = await this.typedDb
      .select({
        id: transactions.id,
        date: sql<string>`strftime('%Y-%m-%d', ${transactions.transaction_date}, 'unixepoch')`,
        landing_account_id: transactions.account_id,
        landing_owner_id: accounts.created_by_user_id,
        amount: transactions.amount,
        type: transactions.type,
        currency: transactions.currency,
        description: transactions.description,
        landing_account: accounts.name,
        category: categories.name,
        category_id: categories.id,
        source_type: categories.income_source_type,
        linked_account_id: scheduleReceipts.account_id,
        due_month: scheduleReceipts.due_month,
      })
      .from(transactions)
      .innerJoin(accounts, eq(accounts.id, transactions.account_id))
      .leftJoin(categories, eq(categories.id, transactions.category_id))
      .leftJoin(scheduleReceipts, eq(scheduleReceipts.transaction_id, transactions.id))
      .where(
        and(
          eq(transactions.workspace_id, workspaceId),
          or(
            eq(scheduleReceipts.account_id, accountId),
            and(
              isNull(scheduleReceipts.account_id),
              eq(transactions.type, 'income'),
              eq(transactions.currency, account.currency),
              eq(categories.income_source_type, 'passive')
            )
          ),
          gte(transactions.transaction_date, new Date(`${month}-01T00:00:00.000Z`)),
          lte(
            transactions.transaction_date,
            new Date(`${lastDayOfMonth(nextMonth)}T23:59:59.999Z`)
          ),
          isNull(transactions.deleted_at)
        )
      )
      .orderBy(asc(transactions.transaction_date));

    const issueOf = (row: (typeof rows)[number]) =>
      this.receiptIssue(row, account.currency, gainIds);
    // Payout accounts count whoever owns them (a coupon into a partner's account is common);
    // the owner check is only the guess when neither a stored nor a learned account exists
    const landsWhereExpected = (row: (typeof rows)[number]) =>
      row.landing_account_id === accountId ||
      (payoutAccounts.size === 0
        ? row.landing_owner_id === account.owner_id
        : payoutAccounts.has(row.landing_account_id));
    const paidFor = (row: (typeof rows)[number]) => row.due_month ?? monthOfDate(row.date);
    const nextMonthPaid = rows.some(
      (row) =>
        row.linked_account_id === accountId && paidFor(row) === nextMonth && issueOf(row) === null
    );

    return rows.flatMap((row): ReceiptCandidate[] => {
      const linked = row.linked_account_id === accountId;
      const issue = issueOf(row);
      if (linked && paidFor(row) !== month) return [];
      if (!linked && issue !== null) return [];
      // Money dated next month is that month's own payment until that month has its receipt
      const datedNextMonth = monthOfDate(row.date) === nextMonth;
      if (!linked && datedNextMonth && nextMonthDue && !nextMonthPaid) return [];
      return [
        {
          transaction_id: row.id,
          date: row.date,
          amount: row.amount,
          currency: row.currency as Currency,
          description: row.description,
          landing_account: row.landing_account,
          category: row.category,
          linked,
          late: monthOfDate(row.date) !== month,
          issue,
          elsewhere: !landsWhereExpected(row),
        },
      ];
    });
  }

  /**
   * Accounts each holding's counted receipts landed in, by holding. A link that no longer counts
   * (recategorised, another currency) teaches nothing.
   */
  private async learnedPayoutAccounts(
    workspaceId: string,
    gainCategoryIds: readonly string[],
    accountId?: string
  ): Promise<Map<string, Set<string>>> {
    const { transactions, categories, scheduleReceipts } = this.schema;
    const holding = this.holdingAccounts;
    const rows = await this.typedDb
      .selectDistinct({ holding: scheduleReceipts.account_id, landing: transactions.account_id })
      .from(scheduleReceipts)
      .innerJoin(transactions, eq(transactions.id, scheduleReceipts.transaction_id))
      .innerJoin(holding, eq(holding.id, scheduleReceipts.account_id))
      .leftJoin(categories, eq(categories.id, transactions.category_id))
      .where(
        and(
          eq(scheduleReceipts.workspace_id, workspaceId),
          accountId === undefined ? undefined : eq(scheduleReceipts.account_id, accountId),
          isNull(transactions.deleted_at),
          sql`${this.countsAsReceipt(gainCategoryIds)} = 1`
        )
      );
    const byHolding = new Map<string, Set<string>>();
    for (const row of rows) {
      const set = byHolding.get(row.holding) ?? new Set<string>();
      set.add(row.landing);
      byHolding.set(row.holding, set);
    }
    return byHolding;
  }

  /** Whether the schedule itself has a payment in `month`: a hand edit above zero, else a computed one. */
  private async expectsPayment(
    workspaceId: string,
    schedule: ScheduleRow,
    currency: string,
    month: string
  ): Promise<boolean> {
    const { accountScheduleOverrides, accountRateSteps } = this.schema;
    const ofAccount = <T extends typeof accountScheduleOverrides | typeof accountRateSteps>(
      table: T
    ) => and(eq(table.workspace_id, workspaceId), eq(table.account_id, schedule.account_id));
    const [[override], steps] = await Promise.all([
      this.typedDb
        .select({ amount: accountScheduleOverrides.amount })
        .from(accountScheduleOverrides)
        .where(and(ofAccount(accountScheduleOverrides), eq(accountScheduleOverrides.month, month))),
      this.typedDb.select().from(accountRateSteps).where(ofAccount(accountRateSteps)),
    ]);
    if (override) return toDecimal(override.amount).greaterThan(0);
    return computePayments(schedule, steps, currency as Currency, lastDayOfMonth(month)).some(
      (payment) => monthOfDate(payment.date) === month
    );
  }

  /** Mark an income transaction as a payout of a holding, for `month` when it arrived late. */
  async linkReceipt(
    workspaceId: string,
    userId: string,
    input: LinkReceiptInput
  ): Promise<{ transaction_id: string; account_id: string; month: string }> {
    const valid = parseInput(linkReceiptSchema, input);
    const account = await this.requireAccount(workspaceId, valid.account_id);
    await this.requireSchedule(workspaceId, valid.account_id);
    const { capital_gain_category_ids: gainIds } = await this.getSettings(workspaceId);

    const { transactions, categories, scheduleReceipts } = this.schema;
    const [transaction] = await this.typedDb
      .select({
        id: transactions.id,
        type: transactions.type,
        currency: transactions.currency,
        category_id: transactions.category_id,
        created_by_token_id: transactions.created_by_token_id,
        date: sql<string>`strftime('%Y-%m-%d', ${transactions.transaction_date}, 'unixepoch')`,
        source_type: categories.income_source_type,
      })
      .from(transactions)
      .leftJoin(categories, eq(categories.id, transactions.category_id))
      .where(
        and(
          eq(transactions.id, valid.transaction_id),
          eq(transactions.workspace_id, workspaceId),
          isNull(transactions.deleted_at)
        )
      );
    if (!transaction) {
      throw new ScheduleServiceError(
        ServiceErrorCode.TRANSACTION_NOT_FOUND,
        'Transaction not found',
        404
      );
    }
    await assertOwnTransaction(transaction);
    await assertCategoriesAllowed([transaction.category_id]);

    const issue = this.receiptIssue(transaction, account.currency, gainIds);
    if (issue !== null) {
      throw new ScheduleServiceError(ServiceErrorCode.VALIDATION_ERROR, LINK_REFUSALS[issue]);
    }
    const arrived = monthOfDate(transaction.date);
    const month = valid.month ?? arrived;
    if (arrived !== month && arrived !== addMonths(month, 1)) {
      throw new ScheduleServiceError(
        ServiceErrorCode.VALIDATION_ERROR,
        'A receipt must be dated in the month it pays or the month after'
      );
    }

    const inserted = await this.typedDb
      .insert(scheduleReceipts)
      .values({
        transaction_id: valid.transaction_id,
        account_id: valid.account_id,
        workspace_id: workspaceId,
        created_by_user_id: userId,
        due_month: arrived === month ? null : month,
      })
      .onConflictDoNothing()
      .returning({ transaction_id: scheduleReceipts.transaction_id });
    if (inserted.length === 0) {
      throw new ScheduleServiceError(
        ServiceErrorCode.CONFLICT,
        'This transaction is already linked to a holding',
        409
      );
    }
    await this.touch(workspaceId);
    return { transaction_id: valid.transaction_id, account_id: valid.account_id, month };
  }

  async unlinkReceipt(workspaceId: string, transactionId: string): Promise<boolean> {
    const { scheduleReceipts, transactions } = this.schema;
    const [linked] = await this.typedDb
      .select({
        id: transactions.id,
        category_id: transactions.category_id,
        created_by_token_id: transactions.created_by_token_id,
      })
      .from(scheduleReceipts)
      .innerJoin(transactions, eq(transactions.id, scheduleReceipts.transaction_id))
      .where(
        and(
          eq(scheduleReceipts.transaction_id, transactionId),
          eq(scheduleReceipts.workspace_id, workspaceId)
        )
      );
    if (!linked) return false;
    await assertOwnTransaction(linked);
    await assertCategoriesAllowed([linked.category_id]);

    await this.typedDb
      .delete(scheduleReceipts)
      .where(
        and(
          eq(scheduleReceipts.transaction_id, transactionId),
          eq(scheduleReceipts.workspace_id, workspaceId)
        )
      );
    await this.touch(workspaceId);
    return true;
  }

  /** Accounts of the workspace that have a schedule, in any year. */
  async scheduledAccountIds(workspaceId: string): Promise<string[]> {
    const { accountSchedules, accounts } = this.schema;
    const rows = await this.typedDb
      .select({ id: accountSchedules.account_id })
      .from(accountSchedules)
      .innerJoin(accounts, eq(accounts.id, accountSchedules.account_id))
      .where(and(eq(accountSchedules.workspace_id, workspaceId), isNull(accounts.deleted_at)));
    return rows.map((row) => row.id);
  }

  async bondTerms(workspaceId: string, perf?: PerfCollector): Promise<Map<string, BondTerms>> {
    const { accountSchedules, accountCashflows, transactions } = this.schema;
    const movedSince = sql`(
      EXISTS (
        SELECT 1 FROM ${transactions} t
        WHERE (t.account_id = ${accountSchedules}.account_id
            OR t.to_account_id = ${accountSchedules}.account_id)
          AND t.type = 'transfer'
          AND t.deleted_at IS NULL
          AND t.created_at > ${accountSchedules}.updated_at
          AND strftime('%Y-%m-%d', t.transaction_date, 'unixepoch') > ${accountSchedules}.purchase_date
      ) OR EXISTS (
        SELECT 1 FROM ${accountCashflows} f
        WHERE f.account_id = ${accountSchedules}.account_id
          AND f.type IN ('contribution', 'withdrawal')
          AND f.created_at > ${accountSchedules}.updated_at
          AND f.flow_date > ${accountSchedules}.purchase_date
      )
    )`.mapWith(Boolean);
    const rows = await trackQuery('ScheduleService.bondTerms', perf, () =>
      this.typedDb
        .select({
          account_id: accountSchedules.account_id,
          instrument_group: accountSchedules.instrument_group,
          principal: accountSchedules.principal,
          purchase_price: accountSchedules.purchase_price,
          maturity_date: accountSchedules.maturity_date,
          disposed_on: accountSchedules.disposed_on,
          money_moved_since: movedSince,
        })
        .from(accountSchedules)
        .where(eq(accountSchedules.workspace_id, workspaceId))
    );
    return new Map(rows.map(({ account_id, ...terms }) => [account_id, terms]));
  }

  // -------------------------------------------------------------------------
  // Open payments: what the schedule still expects, for Recurring and the cell dialog
  // -------------------------------------------------------------------------

  /**
   * Payment months from last month to the end of next month that have no counting receipt,
   * computed from the schedule on read. Last month stays while a late payment can still count.
   */
  async listOpenPayments(
    workspaceId: string,
    request: { accountId?: string } = {},
    now: Date = new Date()
  ): Promise<OpenPaymentsResponse> {
    const { open } = await this.openPaymentsIn(
      workspaceId,
      request.accountId,
      (current) => [addMonths(current, -1), addMonths(current, 1)],
      now
    );
    return open;
  }

  async listUpcomingPayments(
    workspaceId: string,
    now: Date = new Date()
  ): Promise<OpenPaymentsResponse> {
    const { open } = await this.openPaymentsIn(
      workspaceId,
      undefined,
      (current) => [addMonths(current, 1), addMonths(current, RECURRING_LOOKAHEAD_MONTHS)],
      now
    );
    return open;
  }

  /**
   * Open payments in `month`, for Recurring's queue and calendar. The current month also carries
   * last month's unpaid ones, the oldest a receipt can still be recorded for. Only those two
   * months are recordable, as in `recordPayment`.
   */
  async listMonthPayments(
    workspaceId: string,
    month: string,
    now: Date = new Date()
  ): Promise<MonthPaymentsResponse> {
    const [{ open }, received] = await Promise.all([
      this.openPaymentsIn(
        workspaceId,
        undefined,
        (current) => [month === current ? addMonths(current, -1) : month, month],
        now
      ),
      this.receivedPaymentsIn(workspaceId, month),
    ]);
    const oldestRecordable = addMonths(open.current_month, -1);
    return {
      ...open,
      payments: open.payments.map((payment) =>
        payment.month < oldestRecordable ? { ...payment, recordable: false } : payment
      ),
      received,
    };
  }

  /**
   * Each holding's counting receipts for `month`, summed and dated by the latest one. Last month's
   * payments whose latest receipt arrived in `month` come too, so a late one shows on its day.
   */
  private async receivedPaymentsIn(workspaceId: string, month: string): Promise<ReceivedPayment[]> {
    const { accountSchedules, scheduleReceipts, transactions, categories, users } = this.schema;
    const holding = this.holdingAccounts;
    const [converter, settings] = await Promise.all([
      this.exchangeRates.getConverter(workspaceId),
      this.getSettings(workspaceId),
    ]);
    const previous = addMonths(month, -1);
    const receiptMonth = sql<string>`COALESCE(${scheduleReceipts.due_month}, strftime('%Y-%m', ${transactions.transaction_date}, 'unixepoch'))`;
    const rows = await this.typedDb
      .select({
        account_id: scheduleReceipts.account_id,
        month: receiptMonth,
        name: holding.name,
        currency: holding.currency,
        owner_name: users.name,
        instrument_group: accountSchedules.instrument_group,
        cents: sumExactMoneyCents(transactions.amount),
        received_date: sql<string>`strftime('%Y-%m-%d', MAX(${transactions.transaction_date}), 'unixepoch')`,
      })
      .from(scheduleReceipts)
      .innerJoin(transactions, eq(transactions.id, scheduleReceipts.transaction_id))
      .innerJoin(holding, eq(holding.id, scheduleReceipts.account_id))
      .innerJoin(accountSchedules, eq(accountSchedules.account_id, scheduleReceipts.account_id))
      .leftJoin(users, eq(users.id, holding.created_by_user_id))
      .leftJoin(categories, eq(categories.id, transactions.category_id))
      .where(
        and(
          eq(scheduleReceipts.workspace_id, workspaceId),
          isNull(transactions.deleted_at),
          isNull(holding.deleted_at),
          sql`${this.countsAsReceipt(settings.capital_gain_category_ids)} = 1`,
          inArray(receiptMonth, [previous, month])
        )
      )
      .groupBy(scheduleReceipts.account_id, receiptMonth);

    return rows
      .filter((row) => row.month === month || monthOfDate(row.received_date) === month)
      .map((row): ReceivedPayment => {
        const currency = row.currency as Currency;
        const amount = toDecimal(row.cents).dividedBy(100);
        const rate =
          currency === converter.primary
            ? null
            : (converter.rateFor(currency, row.month)?.rate ??
              this.futureRateFor(currency, converter, row.month)?.rate ??
              null);
        return {
          account_id: row.account_id,
          name: row.name,
          owner_name: row.owner_name ?? 'Former member',
          instrument_group: row.instrument_group,
          currency,
          month: row.month,
          amount: moneyString(amount, currency),
          converted:
            rate === null
              ? null
              : moneyString(roundMoney(amount.times(rate), converter.primary), converter.primary),
          received_date: row.received_date,
        };
      })
      .sort(
        (a, b) => a.received_date.localeCompare(b.received_date) || a.name.localeCompare(b.name)
      );
  }

  /**
   * Each holding's first payment from last month on that has no counting receipt, for the
   * Recurring list. Holdings with nothing ahead (matured, sold, closed) are left out.
   */
  async listNextHoldingPayments(
    workspaceId: string,
    now: Date = new Date()
  ): Promise<NextHoldingPaymentsResponse> {
    const { open, frequencies } = await this.openPaymentsIn(
      workspaceId,
      undefined,
      'next_payment',
      now
    );
    const seen = new Set<string>();
    const payments = open.payments.flatMap((payment): NextHoldingPayment[] => {
      if (seen.has(payment.account_id)) return [];
      seen.add(payment.account_id);
      return [{ ...payment, frequency: frequencies.get(payment.account_id)! }];
    });
    return { currency: open.currency, current_month: open.current_month, payments };
  }

  /**
   * Open payments in the months `range` picks from the current month, or from last month through
   * the latest month any schedule can still pay, first open month per holding (`next_payment`).
   */
  private async openPaymentsIn(
    workspaceId: string,
    accountId: string | undefined,
    range: ((current: string) => [from: string, through: string]) | 'next_payment',
    now: Date
  ): Promise<{ open: OpenPaymentsResponse; frequencies: Map<string, ScheduleFrequency> }> {
    // The Recurring list wants each holding's first open month alone
    const firstOnly = range === 'next_payment';
    const [recorded, converter, settings, lastPayment] = await Promise.all([
      this.recordedMonths(workspaceId, now),
      this.exchangeRates.getConverter(workspaceId),
      this.getSettings(workspaceId),
      firstOnly ? this.lastPaymentMonth(workspaceId) : null,
    ]);
    const { current, today } = recorded;
    const [fromMonth, throughMonth] = firstOnly
      ? [addMonths(current, -1), nextPaymentWindowEnd(current, lastPayment)]
      : range(current);
    const window = monthRange(fromMonth, throughMonth);
    const windowEnd = window[window.length - 1]!;
    const gainIds = settings.capital_gain_category_ids;
    const {
      accounts,
      users,
      accountSchedules,
      accountScheduleOverrides,
      accountRateSteps,
      scheduleReceipts,
      transactions,
      categories,
      recurringTemplates,
    } = this.schema;
    const holding = this.holdingAccounts;
    const counts = this.countsAsReceipt(gainIds);
    const receiptMonth = sql<string>`COALESCE(${scheduleReceipts.due_month}, strftime('%Y-%m', ${transactions.transaction_date}, 'unixepoch'))`;
    const ofHolding = accountId;

    const [holdingRows, overrides, steps, received, receipts] = await Promise.all([
      this.typedDb
        .select({
          schedule: accountSchedules,
          name: accounts.name,
          currency: accounts.currency,
          status: accounts.status,
          owner_name: users.name,
        })
        .from(accountSchedules)
        .innerJoin(accounts, eq(accounts.id, accountSchedules.account_id))
        .leftJoin(users, eq(users.id, accounts.created_by_user_id))
        .where(
          and(
            eq(accountSchedules.workspace_id, workspaceId),
            isNull(accounts.deleted_at),
            ofHolding === undefined ? undefined : eq(accountSchedules.account_id, ofHolding)
          )
        )
        .orderBy(asc(accounts.name)),
      this.typedDb
        .select()
        .from(accountScheduleOverrides)
        .where(
          and(
            eq(accountScheduleOverrides.workspace_id, workspaceId),
            gte(accountScheduleOverrides.month, window[0]!),
            lte(accountScheduleOverrides.month, windowEnd)
          )
        ),
      this.typedDb
        .select()
        .from(accountRateSteps)
        .where(eq(accountRateSteps.workspace_id, workspaceId)),
      this.typedDb
        .selectDistinct({ account_id: scheduleReceipts.account_id, month: receiptMonth })
        .from(scheduleReceipts)
        .innerJoin(transactions, eq(transactions.id, scheduleReceipts.transaction_id))
        .innerJoin(holding, eq(holding.id, scheduleReceipts.account_id))
        .leftJoin(categories, eq(categories.id, transactions.category_id))
        .where(
          and(
            eq(scheduleReceipts.workspace_id, workspaceId),
            isNull(transactions.deleted_at),
            sql`${counts} = 1`,
            sql`${receiptMonth} >= ${window[0]!}`,
            sql`${receiptMonth} <= ${windowEnd}`
          )
        ),
      // One row per holding: SQLite fills bare columns from the row that holds the MAX
      this.typedDb
        .select({
          holding_id: scheduleReceipts.account_id,
          landing_id: transactions.account_id,
          category_id: transactions.category_id,
          date: sql<string>`strftime('%Y-%m-%d', MAX(${transactions.transaction_date}), 'unixepoch')`,
        })
        .from(scheduleReceipts)
        .innerJoin(transactions, eq(transactions.id, scheduleReceipts.transaction_id))
        .innerJoin(holding, eq(holding.id, scheduleReceipts.account_id))
        .leftJoin(categories, eq(categories.id, transactions.category_id))
        .where(
          and(
            eq(scheduleReceipts.workspace_id, workspaceId),
            ofHolding === undefined ? undefined : eq(scheduleReceipts.account_id, ofHolding),
            isNull(transactions.deleted_at),
            sql`${counts} = 1`
          )
        )
        .groupBy(scheduleReceipts.account_id),
    ]);

    const lastReceipt = new Map(receipts.map((row) => [row.holding_id, row]));
    // The stored payout account wins; only without one does the last counted receipt's account
    const landingByHolding = new Map(
      holdingRows.flatMap((row) => {
        const id =
          row.schedule.payout_account_id ?? lastReceipt.get(row.schedule.account_id)?.landing_id;
        return id ? [[row.schedule.account_id, id] as const] : [];
      })
    );
    const landingIds = [...new Set(landingByHolding.values())];
    const categoryIds = [
      ...new Set([...lastReceipt.values()].flatMap((row) => row.category_id ?? [])),
    ];
    const [landingRows, categoryRows, templateRows] = await Promise.all([
      landingIds.length === 0
        ? []
        : this.typedDb
            .select({ id: accounts.id, name: accounts.name, status: accounts.status })
            .from(accounts)
            .where(
              and(
                eq(accounts.workspace_id, workspaceId),
                inArray(accounts.id, landingIds),
                isNull(accounts.deleted_at)
              )
            ),
      categoryIds.length === 0
        ? []
        : this.typedDb
            .select({ id: categories.id, name: categories.name })
            .from(categories)
            .where(
              and(
                eq(categories.workspace_id, workspaceId),
                inArray(categories.id, categoryIds),
                eq(categories.type, 'income'),
                eq(categories.is_active, true),
                eq(categories.income_source_type, 'passive')
              )
            ),
      landingIds.length === 0
        ? []
        : this.typedDb
            .select({
              id: recurringTemplates.id,
              name: recurringTemplates.name,
              amount: recurringTemplates.amount,
              currency: recurringTemplates.currency,
              account_id: recurringTemplates.account_id,
              account_name: accounts.name,
            })
            .from(recurringTemplates)
            .innerJoin(categories, eq(categories.id, recurringTemplates.category_id))
            .innerJoin(accounts, eq(accounts.id, recurringTemplates.account_id))
            .where(
              and(
                eq(recurringTemplates.workspace_id, workspaceId),
                eq(recurringTemplates.type, 'income'),
                eq(recurringTemplates.status, 'active'),
                eq(categories.income_source_type, 'passive'),
                inArray(recurringTemplates.account_id, landingIds)
              )
            )
            .orderBy(asc(recurringTemplates.name)),
    ]);
    const openLanding = new Map(
      landingRows.filter((row) => row.status !== 'closed').map((row) => [row.id, row])
    );
    const passiveCategories = new Map(
      categoryRows.filter((row) => !gainIds.includes(row.id)).map((row) => [row.id, row])
    );
    const receivedKeys = new Set(received.map((row) => `${row.account_id}:${row.month}`));

    const payments = holdingRows.flatMap((row): OpenPayment[] => {
      const terms = row.schedule;
      const accountId = terms.account_id;
      const currency = row.currency as Currency;
      // A sold holding pays nothing more; its sale proceeds are not a coupon
      if (terms.disposed_on !== null && terms.disposed_on <= today) return [];
      const maturityMonth = terms.maturity_date === null ? null : monthOfDate(terms.maturity_date);
      if (row.status === 'closed' && (maturityMonth === null || maturityMonth < window[0]!)) {
        return [];
      }
      const lastHeld = lastHeldDate(terms);
      const firstHeldMonth = monthOfDate(terms.purchase_date);
      const lastHeldMonth = lastHeld === null ? null : monthOfDate(lastHeld);
      const due = computePayments(
        terms,
        steps.filter((step) => step.account_id === accountId),
        currency,
        lastDayOfMonth(windowEnd)
      );
      const dueByMonth = Map.groupBy(due, (payment) => monthOfDate(payment.date));
      const last = lastReceipt.get(accountId) ?? null;
      // A closed account is never prefilled, and a closed stored one does not fall back
      const landingId = landingByHolding.get(accountId);
      const landing = landingId ? (openLanding.get(landingId) ?? null) : null;
      const category =
        last?.category_id != null ? (passiveCategories.get(last.category_id) ?? null) : null;
      const latestRate =
        currency === converter.primary
          ? null
          : (this.futureRateFor(currency, converter, current)?.rate ?? null);
      // A past month has its own month-end rate once one is stored; later months use the latest
      const rateFor = (month: string) =>
        currency === converter.primary
          ? null
          : month < current
            ? (converter.rateFor(currency, month)?.rate ?? latestRate)
            : latestRate;

      const openIn = (month: string): OpenPayment[] => {
        if (month < firstHeldMonth || (lastHeldMonth !== null && month > lastHeldMonth)) return [];
        if (receivedKeys.has(`${accountId}:${month}`)) return [];
        const inMonth = dueByMonth.get(month) ?? [];
        const computed =
          inMonth.length === 0
            ? null
            : inMonth.reduce((sum, payment) => sum.plus(payment.amount), ZERO);
        const override = overrides.find(
          (entry) => entry.account_id === accountId && entry.month === month
        );
        const expected = override ? toDecimal(override.amount) : computed;
        if (expected === null || !expected.greaterThan(0)) return [];

        const estimate = estimatePaymentDate(
          month,
          inMonth.map((payment) => payment.date),
          last?.date ?? null
        );
        const state = month < current ? 'overdue' : month === current ? 'due' : 'upcoming';
        const monthStart = `${month}-01`;
        const defaultDate =
          state === 'overdue'
            ? today
            : state === 'upcoming'
              ? (estimate?.date ?? monthStart)
              : estimate && estimate.date <= today
                ? estimate.date
                : today;
        return [
          {
            account_id: accountId,
            name: row.name,
            owner_name: row.owner_name ?? 'Former member',
            instrument_group: terms.instrument_group,
            currency,
            month,
            state,
            recordable: state !== 'upcoming',
            amount: moneyString(expected, currency),
            source: override ? 'override' : 'computed',
            estimated_date: estimate?.date ?? null,
            estimated_date_source: estimate?.source ?? null,
            default_date: defaultDate,
            matures: maturityMonth === month,
            principal: terms.principal,
            converted:
              rateFor(month) === null
                ? null
                : moneyString(
                    roundMoney(expected.times(rateFor(month)!), converter.primary),
                    converter.primary
                  ),
            landing_account: landing ? { id: landing.id, name: landing.name } : null,
            category: category ? { id: category.id, name: category.name } : null,
          },
        ];
      };
      if (!firstOnly) return window.flatMap(openIn);
      for (const month of window) {
        const first = openIn(month);
        if (first.length > 0) return first;
      }
      return [];
    });
    payments.sort(
      (a, b) =>
        a.month.localeCompare(b.month) ||
        (a.estimated_date ?? '').localeCompare(b.estimated_date ?? '') ||
        a.name.localeCompare(b.name)
    );

    const holdingsByLanding = new Map<string, string[]>();
    for (const row of holdingRows) {
      const landingId = landingByHolding.get(row.schedule.account_id);
      if (!landingId) continue;
      holdingsByLanding.set(landingId, [...(holdingsByLanding.get(landingId) ?? []), row.name]);
    }

    const open: OpenPaymentsResponse = {
      currency: converter.primary,
      current_month: current,
      today,
      has_holdings: holdingRows.length > 0,
      payments,
      duplicate_templates: templateRows.flatMap((template) => {
        const holdingNames = holdingsByLanding.get(template.account_id);
        if (!holdingNames) return [];
        return [
          {
            template_id: template.id,
            name: template.name,
            amount: template.amount,
            currency: template.currency as Currency,
            account_name: template.account_name,
            holding_names: holdingNames,
          },
        ];
      }),
    };
    const frequencies = new Map(
      holdingRows.map((row) => [row.schedule.account_id, row.schedule.frequency] as const)
    );
    return { open, frequencies };
  }

  /**
   * Open non-debt accounts, grouped as the holding form's "Pays into" list, and passive income
   * categories without the capital gain ones, for the record payment form.
   */
  async paymentFormChoices(workspaceId: string): Promise<PaymentFormChoices> {
    const { accounts, categories, users } = this.schema;
    const [settings, accountRows, owners, categoryRows] = await Promise.all([
      this.getSettings(workspaceId),
      this.typedDb
        .select({
          id: accounts.id,
          name: accounts.name,
          currency: accounts.currency,
          type: accounts.type,
          account_class: accounts.account_class,
          created_by_user_id: accounts.created_by_user_id,
        })
        .from(accounts)
        .where(
          and(
            eq(accounts.workspace_id, workspaceId),
            isNull(accounts.deleted_at),
            eq(accounts.status, 'active')
          )
        ),
      this.typedDb
        .select({ id: users.id, name: users.name })
        .from(users)
        .where(and(eq(users.workspace_id, workspaceId), isNull(users.deleted_at)))
        .orderBy(asc(users.name)),
      this.typedDb
        .select({ id: categories.id, name: categories.name })
        .from(categories)
        .where(
          and(
            eq(categories.workspace_id, workspaceId),
            eq(categories.type, 'income'),
            eq(categories.is_active, true),
            eq(categories.income_source_type, 'passive')
          )
        )
        .orderBy(asc(categories.name)),
    ]);
    const gains = new Set(settings.capital_gain_category_ids);
    return {
      account_groups: groupPayoutAccounts(accountRows, [], owners),
      categories: categoryRows.filter((row) => !gains.has(row.id)),
    };
  }

  /**
   * Record an open payment month: the income transaction in the landing account, its audit row
   * and its receipt link, written in one database transaction.
   */
  async recordPayment(
    workspaceId: string,
    userId: string,
    input: RecordPaymentInput,
    now: Date = new Date()
  ): Promise<RecordedPayment> {
    const prepared = await this.prepareRecordPayment(workspaceId, userId, input, now);
    runTransaction(this.db, (tx) => this.writeRecordedPayment(tx, prepared));
    await this.touch(workspaceId);
    return prepared.recorded;
  }

  async prepareRecordPayment(
    workspaceId: string,
    userId: string,
    input: RecordPaymentInput,
    now: Date = new Date()
  ): Promise<PreparedPayment> {
    const valid = parseInput(recordPaymentSchema, input);
    const holding = await this.requireAccount(workspaceId, valid.account_id);
    await this.requireSchedule(workspaceId, valid.account_id);

    const { payments } = await this.listOpenPayments(
      workspaceId,
      { accountId: valid.account_id },
      now
    );
    const open = payments.find((payment) => payment.month === valid.month);
    if (!open) {
      throw new ScheduleServiceError(
        ServiceErrorCode.CONFLICT,
        'This month has no open payment: a receipt already counts for it, or the schedule expects nothing',
        409
      );
    }
    if (!open.recordable) {
      throw new ScheduleServiceError(
        ServiceErrorCode.VALIDATION_ERROR,
        "Next month's payment can be recorded once it arrives"
      );
    }
    const arrived = monthOfDate(valid.date);
    if (arrived !== valid.month && arrived !== addMonths(valid.month, 1)) {
      throw new ScheduleServiceError(
        ServiceErrorCode.VALIDATION_ERROR,
        'A payment must be dated in the month it pays or the month after'
      );
    }

    const { accounts, categories } = this.schema;
    const [[landing], [category], settings] = await Promise.all([
      this.typedDb
        .select({ currency: accounts.currency, account_class: accounts.account_class })
        .from(accounts)
        .where(
          and(
            eq(accounts.id, valid.landing_account_id),
            eq(accounts.workspace_id, workspaceId),
            isNull(accounts.deleted_at)
          )
        ),
      this.typedDb
        .select({ type: categories.type, source_type: categories.income_source_type })
        .from(categories)
        .where(and(eq(categories.id, valid.category_id), eq(categories.workspace_id, workspaceId))),
      this.getSettings(workspaceId),
    ]);
    if (!landing) {
      throw new ScheduleServiceError(ServiceErrorCode.ACCOUNT_NOT_FOUND, 'Account not found', 404);
    }
    if (landing.account_class === 'debt') {
      throw new ScheduleServiceError(
        ServiceErrorCode.VALIDATION_ERROR,
        'Payments cannot land in a debt account'
      );
    }
    if (landing.currency !== holding.currency) {
      throw new ScheduleServiceError(
        ServiceErrorCode.VALIDATION_ERROR,
        "The payment must land in an account in the holding's currency"
      );
    }
    if (!category) {
      throw new ScheduleServiceError(
        ServiceErrorCode.CATEGORY_NOT_FOUND,
        'Category not found',
        404
      );
    }
    const issue = this.receiptIssue(
      {
        type: category.type,
        currency: holding.currency,
        source_type: category.source_type,
        category_id: valid.category_id,
      },
      holding.currency,
      settings.capital_gain_category_ids
    );
    if (issue !== null) {
      throw new ScheduleServiceError(ServiceErrorCode.VALIDATION_ERROR, LINK_REFUSALS[issue]);
    }

    const prepared = await this.transactions.prepareCreate({
      workspace_id: workspaceId,
      created_by_user_id: userId,
      type: 'income',
      amount: normalizeAmount(valid.amount),
      currency: holding.currency as Currency,
      category_id: valid.category_id,
      account_id: valid.landing_account_id,
      transaction_date: new Date(`${valid.date}T00:00:00.000Z`),
      description: valid.description?.trim() || `${open.name} payment for ${valid.month}`,
    });
    const transactionId = prepared.values.id;
    const dueMonth = arrived === valid.month ? null : valid.month;
    return {
      workspaceId,
      userId,
      transaction: prepared,
      capitalGainCategoryIds: settings.capital_gain_category_ids,
      recorded: {
        transaction_id: transactionId,
        account_id: valid.account_id,
        month: valid.month,
        due_month: dueMonth,
      },
    };
  }

  writeRecordedPayment(tx: DbTransaction, payment: PreparedPayment): void {
    const { scheduleReceipts, transactions, categories } = this.schema;
    const { workspaceId, userId, recorded } = payment;
    const holdingAlias = this.holdingAccounts;
    const receiptMonth = sql<string>`COALESCE(${scheduleReceipts.due_month}, strftime('%Y-%m', ${transactions.transaction_date}, 'unixepoch'))`;
    const counts = this.countsAsReceipt(payment.capitalGainCategoryIds);
    const takenSinceTheChecks = tx
      .select({ id: scheduleReceipts.transaction_id })
      .from(scheduleReceipts)
      .innerJoin(transactions, eq(transactions.id, scheduleReceipts.transaction_id))
      .innerJoin(holdingAlias, eq(holdingAlias.id, scheduleReceipts.account_id))
      .leftJoin(categories, eq(categories.id, transactions.category_id))
      .where(
        and(
          eq(scheduleReceipts.workspace_id, workspaceId),
          eq(scheduleReceipts.account_id, recorded.account_id),
          isNull(transactions.deleted_at),
          sql`${counts} = 1`,
          sql`${receiptMonth} = ${recorded.month}`
        )
      )
      .get();
    if (takenSinceTheChecks) {
      throw new ScheduleServiceError(
        ServiceErrorCode.CONFLICT,
        'A receipt already counts for this month',
        409
      );
    }
    this.transactions.insertPrepared(tx, payment.transaction);
    tx.insert(scheduleReceipts)
      .values({
        transaction_id: recorded.transaction_id,
        account_id: recorded.account_id,
        workspace_id: workspaceId,
        created_by_user_id: userId,
        due_month: recorded.due_month,
      })
      .run();
  }

  // -------------------------------------------------------------------------
  // The year grid
  // -------------------------------------------------------------------------

  /** The latest month a schedule names: a maturity, a first payment or a hand edit. */
  private async lastPaymentMonth(workspaceId: string): Promise<string | null> {
    const { accountSchedules, accountScheduleOverrides, accounts } = this.schema;
    const [[terms], [edits]] = await Promise.all([
      this.typedDb
        .select({
          latest: sql<
            string | null
          >`MAX(MAX(COALESCE(${accountSchedules.maturity_date}, '')), MAX(COALESCE(${accountSchedules.first_payment_date}, '')))`,
        })
        .from(accountSchedules)
        .innerJoin(accounts, eq(accounts.id, accountSchedules.account_id))
        .where(and(eq(accountSchedules.workspace_id, workspaceId), isNull(accounts.deleted_at))),
      this.typedDb
        .select({ latest: sql<string | null>`MAX(${accountScheduleOverrides.month})` })
        .from(accountScheduleOverrides)
        .innerJoin(accounts, eq(accounts.id, accountScheduleOverrides.account_id))
        .where(
          and(eq(accountScheduleOverrides.workspace_id, workspaceId), isNull(accounts.deleted_at))
        ),
    ]);
    const months = [terms?.latest, edits?.latest]
      .filter((value): value is string => !!value)
      .map(monthOfDate);
    return months.length === 0 ? null : months.sort().at(-1)!;
  }

  private async recordedMonths(
    workspaceId: string,
    now: Date
  ): Promise<RecordedMonths & { today: string }> {
    const { transactions } = this.schema;
    const month = (aggregate: 'MIN' | 'MAX') =>
      sql<
        string | null
      >`strftime('%Y-%m', ${sql.raw(aggregate)}(${transactions.transaction_date}), 'unixepoch')`;
    const [[range], today] = await Promise.all([
      this.typedDb
        .select({ first: month('MIN'), last: month('MAX') })
        .from(transactions)
        .where(and(eq(transactions.workspace_id, workspaceId), isNull(transactions.deleted_at))),
      this.meta.getWorkspaceToday(workspaceId, now),
    ]);
    return {
      current: monthOfDate(today),
      today,
      first: range?.first ?? null,
      last: range?.last ?? null,
    };
  }

  /**
   * The rate for months not received yet: the latest stored month-end rate, else the
   * workspace default. Null for the primary currency or when neither exists.
   */
  private futureRateFor(
    currency: Currency,
    converter: FxConverter,
    currentMonth: string
  ): FutureFx | null {
    if (currency === converter.primary) return null;
    const latest = converter.latestFor(currency, currentMonth) ?? converter.latestFor(currency);
    if (!latest) return null;
    return {
      currency,
      rate: latest.rate,
      month: latest.source_month,
      source: latest.source === 'default' ? 'workspace_default' : 'latest_month_end',
    };
  }

  /**
   * Income per month, currency and category for a year. `linked` is 1 only while the link
   * counts, and a counted receipt belongs to the holding's owner, not to whoever booked it.
   */
  private async loadIncome(
    workspaceId: string,
    year: number,
    ownerId: string | undefined,
    gainCategoryIds: readonly string[]
  ) {
    const { transactions, categories, scheduleReceipts } = this.schema;
    const holding = this.holdingAccounts;
    const arrived = sql<string>`strftime('%Y-%m', ${transactions.transaction_date}, 'unixepoch')`;
    const linked = sql<number>`CASE WHEN ${scheduleReceipts.transaction_id} IS NOT NULL
      AND ${this.countsAsReceipt(gainCategoryIds)} = 1 THEN 1 ELSE 0 END`;
    // A counted late payment sits in the month it was due, as it does in the grid
    const month = sql<string>`CASE WHEN ${linked} = 1
      THEN COALESCE(${scheduleReceipts.due_month}, ${arrived}) ELSE ${arrived} END`;
    const owner = sql<string>`CASE WHEN ${linked} = 1 THEN ${holding.created_by_user_id}
      ELSE ${transactions.created_by_user_id} END`;
    return this.typedDb
      .select({
        month,
        currency: transactions.currency,
        category_id: categories.id,
        category_name: categories.name,
        source_type: categories.income_source_type,
        linked,
        cents: sumExactMoneyCents(transactions.amount),
      })
      .from(transactions)
      .innerJoin(categories, eq(categories.id, transactions.category_id))
      .leftJoin(scheduleReceipts, eq(scheduleReceipts.transaction_id, transactions.id))
      .leftJoin(holding, eq(holding.id, scheduleReceipts.account_id))
      .where(
        and(
          eq(transactions.workspace_id, workspaceId),
          eq(transactions.type, 'income'),
          // One month past the year: a December payment may arrive in January
          gte(transactions.transaction_date, new Date(`${year}-01-01T00:00:00.000Z`)),
          lte(transactions.transaction_date, new Date(`${year + 1}-01-31T23:59:59.999Z`)),
          sql`${month} >= ${`${year}-01`}`,
          sql`${month} <= ${`${year}-12`}`,
          isNull(transactions.deleted_at),
          ownerId === undefined ? undefined : sql`${owner} = ${ownerId}`
        )
      )
      .groupBy(month, transactions.currency, categories.id, linked);
  }

  /** Twelve cells per holding for a calendar year, with group, owner and household totals. */
  async getYear(
    workspaceId: string,
    request: { year?: number; ownerId?: string } = {},
    now: Date = new Date()
  ): Promise<ScheduleYearResponse> {
    const [recorded, converter, settings] = await Promise.all([
      this.recordedMonths(workspaceId, now),
      this.exchangeRates.getConverter(workspaceId),
      this.getSettings(workspaceId),
    ]);
    const year = request.year ?? Number(recorded.current.slice(0, 4));
    const months = yearMonths(year);
    const comingYear = monthRange(addMonths(recorded.current, 1), addMonths(recorded.current, 12));
    const primary = converter.primary;
    const {
      accounts,
      users,
      accountSchedules,
      accountScheduleOverrides,
      accountRateSteps,
      scheduleReceipts,
      transactions,
      categories,
    } = this.schema;
    const holding = this.holdingAccounts;
    const gainIds = settings.capital_gain_category_ids;
    const counts = this.countsAsReceipt(gainIds);

    // A late payment counts in the month it was due
    const receiptMonth = sql<string>`COALESCE(${scheduleReceipts.due_month}, strftime('%Y-%m', ${transactions.transaction_date}, 'unixepoch'))`;
    const [
      owners,
      holdingRows,
      overrides,
      steps,
      receipts,
      income,
      lastReceipts,
      learned,
      names,
      bondTerms,
    ] = await Promise.all([
      this.typedDb
        .select({ id: users.id, name: users.name })
        .from(users)
        .where(and(eq(users.workspace_id, workspaceId), isNull(users.deleted_at)))
        .orderBy(asc(users.name)),
      this.typedDb
        .select({
          schedule: accountSchedules,
          name: accounts.name,
          currency: accounts.currency,
          status: accounts.status,
          owner_id: accounts.created_by_user_id,
        })
        .from(accountSchedules)
        .innerJoin(accounts, eq(accounts.id, accountSchedules.account_id))
        .where(
          and(
            eq(accountSchedules.workspace_id, workspaceId),
            isNull(accounts.deleted_at),
            request.ownerId === undefined
              ? undefined
              : eq(accounts.created_by_user_id, request.ownerId)
          )
        )
        .orderBy(asc(accounts.name)),
      this.typedDb
        .select()
        .from(accountScheduleOverrides)
        .where(
          and(
            eq(accountScheduleOverrides.workspace_id, workspaceId),
            or(
              between(accountScheduleOverrides.month, months[0]!, months[11]!),
              between(accountScheduleOverrides.month, comingYear[0]!, comingYear[11]!)
            )
          )
        ),
      this.typedDb
        .select()
        .from(accountRateSteps)
        .where(eq(accountRateSteps.workspace_id, workspaceId)),
      this.typedDb
        .select({
          account_id: scheduleReceipts.account_id,
          month: receiptMonth,
          counts,
          cents: sumExactMoneyCents(transactions.amount),
          links: sql<number>`COUNT(*)`,
          last_date: sql<string>`strftime('%Y-%m-%d', MAX(${transactions.transaction_date}), 'unixepoch')`,
        })
        .from(scheduleReceipts)
        .innerJoin(transactions, eq(transactions.id, scheduleReceipts.transaction_id))
        .innerJoin(holding, eq(holding.id, scheduleReceipts.account_id))
        .leftJoin(categories, eq(categories.id, transactions.category_id))
        .where(
          and(
            eq(scheduleReceipts.workspace_id, workspaceId),
            sql`${receiptMonth} >= ${months[0]!}`,
            sql`${receiptMonth} <= ${months[11]!}`,
            isNull(transactions.deleted_at)
          )
        )
        .groupBy(scheduleReceipts.account_id, receiptMonth, counts),
      this.loadIncome(workspaceId, year, request.ownerId, gainIds),
      this.typedDb
        .select({
          account_id: scheduleReceipts.account_id,
          date: sql<string>`strftime('%Y-%m-%d', MAX(${transactions.transaction_date}), 'unixepoch')`,
        })
        .from(scheduleReceipts)
        .innerJoin(transactions, eq(transactions.id, scheduleReceipts.transaction_id))
        .innerJoin(holding, eq(holding.id, scheduleReceipts.account_id))
        .leftJoin(categories, eq(categories.id, transactions.category_id))
        .where(
          and(
            eq(scheduleReceipts.workspace_id, workspaceId),
            isNull(transactions.deleted_at),
            sql`${counts} = 1`
          )
        )
        .groupBy(scheduleReceipts.account_id),
      this.learnedPayoutAccounts(workspaceId, gainIds),
      this.typedDb
        .select({ id: accounts.id, name: accounts.name })
        .from(accounts)
        .where(eq(accounts.workspace_id, workspaceId)),
      this.bondTerms(workspaceId),
    ]);
    const accountNames = new Map(names.map((row) => [row.id, row.name]));
    const lastReceiptByAccount = new Map(lastReceipts.map((row) => [row.account_id, row.date]));
    let nextPaymentDate: string | null = null;

    const ownerNames = new Map(owners.map((owner) => [owner.id, owner.name]));
    const missingFx = new Set<Currency>();
    const futureByCurrency = new Map<Currency, FutureFx | null>();
    const futureFor = (currency: Currency) => {
      if (!futureByCurrency.has(currency)) {
        futureByCurrency.set(currency, this.futureRateFor(currency, converter, recorded.current));
      }
      return futureByCurrency.get(currency) ?? null;
    };

    const householdTotals = emptyTotals();
    const groupTotals = new Map(INSTRUMENT_GROUPS.map((group) => [group, emptyTotals()]));
    const groupCounts = new Map<string, number>();
    const ownerTotals = new Map<string, Decimal[]>();
    let missedCount = 0;
    let receivedTotal = ZERO;
    let remainingTotal = ZERO;
    let beforeRecordsTotal = ZERO;

    const holdings: ScheduleHolding[] = holdingRows.flatMap((row): ScheduleHolding[] => {
      const currency = row.currency as Currency;
      const accountId = row.schedule.account_id;
      const cells = buildHoldingYear({
        year,
        currency,
        reportCurrency: primary,
        terms: row.schedule,
        steps: steps.filter((step) => step.account_id === accountId),
        overrides: new Map(
          overrides
            .filter((override) => override.account_id === accountId)
            .map((override) => [override.month, override.amount])
        ),
        receipts: new Map(
          receipts
            .filter((receipt) => receipt.account_id === accountId && receipt.counts === 1)
            .map((receipt) => [receipt.month, toDecimal(receipt.cents).dividedBy(100).toFixed()])
        ),
        isClosed: (month) => isMonthClosed(month, recorded),
        storedRate: (month) => converter.rateFor(currency, month)?.rate ?? null,
        assumedRate: futureFor(currency)?.rate ?? null,
      });

      const hasUnmatched = receipts.some(
        (receipt) => receipt.account_id === accountId && receipt.counts !== 1
      );
      // A holding shows only in the years it was held, paid something or has a link to look at
      if (!cells.some((cell) => cell.held || cell.amount !== null) && !hasUnmatched) return [];

      const group = groupTotals.get(row.schedule.instrument_group)!;
      const owner = ownerTotals.get(row.owner_id) ?? emptyTotals();
      ownerTotals.set(row.owner_id, owner);
      groupCounts.set(
        row.schedule.instrument_group,
        (groupCounts.get(row.schedule.instrument_group) ?? 0) + 1
      );

      let total = ZERO;
      let totalConverted = ZERO;
      const overrideByMonth = new Map(
        overrides
          .filter((override) => override.account_id === accountId)
          .map((override) => [override.month, override.amount])
      );
      const unmatchedByMonth = new Map(
        receipts
          .filter((receipt) => receipt.account_id === accountId && receipt.counts !== 1)
          .map((receipt) => [receipt.month, receipt.links])
      );
      const lastReceiptDate = lastReceiptByAccount.get(accountId) ?? null;
      const receivedDateByMonth = new Map(
        receipts
          .filter((receipt) => receipt.account_id === accountId && receipt.counts === 1)
          .map((receipt) => [receipt.month, receipt.last_date])
      );
      const serialized = cells.map((cell, index): ScheduleCell => {
        if (cell.basis === 'missed') missedCount += 1;
        // An estimate is for a payment still to come: scheduled, from the current month on
        const showsSchedule =
          (cell.basis === 'scheduled' || cell.basis === 'override') &&
          cell.month >= recorded.current;
        const estimate = showsSchedule
          ? estimatePaymentDate(cell.month, cell.payment_dates, lastReceiptDate)
          : null;
        if (
          estimate &&
          cell.month === recorded.current &&
          estimate.date >= recorded.today &&
          (nextPaymentDate === null || estimate.date < nextPaymentDate)
        ) {
          nextPaymentDate = estimate.date;
        }
        if (cell.amount !== null) {
          total = total.plus(cell.amount);
          if (cell.converted === null) {
            missingFx.add(currency);
          } else {
            if (cell.basis === 'received') receivedTotal = receivedTotal.plus(cell.converted);
            else if (isBeforeRecords(cell.month, recorded)) {
              beforeRecordsTotal = beforeRecordsTotal.plus(cell.converted);
            } else remainingTotal = remainingTotal.plus(cell.converted);
            totalConverted = totalConverted.plus(cell.converted);
            group[index] = group[index]!.plus(cell.converted);
            owner[index] = owner[index]!.plus(cell.converted);
            householdTotals[index] = householdTotals[index]!.plus(cell.converted);
          }
        }
        const money = (value: Decimal | null) =>
          value === null ? null : moneyString(value, currency);
        return {
          month: cell.month,
          held: cell.held,
          matures: cell.matures,
          basis: cell.basis,
          amount: money(cell.amount),
          converted: cell.converted === null ? null : moneyString(cell.converted, primary),
          expected: money(cell.expected),
          computed: money(cell.computed),
          override: overrideByMonth.get(cell.month) ?? null,
          fx_rate: cell.fx_rate === null ? null : rateString(cell.fx_rate),
          payment_dates: cell.payment_dates,
          estimated_date: estimate?.date ?? null,
          estimated_date_source: estimate?.source ?? null,
          received_date:
            cell.basis === 'received' ? (receivedDateByMonth.get(cell.month) ?? null) : null,
          unmatched_receipts: unmatchedByMonth.get(cell.month) ?? 0,
        };
      });

      return [
        {
          ...toSchedule(row.schedule),
          name: row.name,
          currency,
          status: row.status as 'active' | 'closed',
          owner_id: row.owner_id,
          owner_name: ownerNames.get(row.owner_id) ?? 'Former member',
          payment_day: paymentDayBasis(row.schedule, lastReceiptDate),
          last_receipt_date: lastReceiptDate,
          payout_account_name: row.schedule.payout_account_id
            ? (accountNames.get(row.schedule.payout_account_id) ?? null)
            : null,
          payout_suggestion: payoutSuggestion(learned.get(row.schedule.account_id), accountNames),
          money_moved_since: bondTerms.get(accountId)?.money_moved_since ?? false,
          income_on_price_pct:
            row.status === 'closed'
              ? null
              : incomeOnPrice({
                  terms: row.schedule,
                  steps: steps.filter((step) => step.account_id === accountId),
                  overrides: overrideByMonth,
                  purchasePrice: row.schedule.purchase_price,
                  currency,
                  months: comingYear,
                }),
          cells: serialized,
          total: moneyString(total, currency),
          total_converted: moneyString(totalConverted, primary),
        },
      ];
    });

    holdings.sort(
      (a, b) => a.owner_name.localeCompare(b.owner_name) || a.name.localeCompare(b.name)
    );

    const realized = this.buildRealized(income, months, converter, settings, missingFx);
    const currentIndex = months.indexOf(recorded.current);
    const secondaryFuture = converter.secondary ? futureFor(converter.secondary) : null;
    const yearTotal = receivedTotal.plus(remainingTotal).plus(beforeRecordsTotal);

    return {
      year,
      currency: primary,
      current_month: recorded.current,
      today: recorded.today,
      months: months.map((month, index) => ({
        month,
        closed: isMonthClosed(month, recorded),
        before_records: isBeforeRecords(month, recorded),
        receipts: monthReceipts(holdings, index),
      })),
      owner_id: request.ownerId ?? null,
      owners,
      holdings,
      groups: INSTRUMENT_GROUPS.filter((group) => groupCounts.has(group)).map((group) => ({
        instrument_group: group,
        count: groupCounts.get(group)!,
        ...totalsRow(groupTotals.get(group)!, primary),
      })),
      owner_totals: owners
        .filter((owner) => ownerTotals.has(owner.id))
        .map((owner) => ({
          owner_id: owner.id,
          owner_name: owner.name,
          ...totalsRow(ownerTotals.get(owner.id)!, primary),
        })),
      totals: totalsRow(householdTotals, primary),
      missed_count: missedCount,
      summary: {
        expected: moneyString(yearTotal, primary),
        received: moneyString(receivedTotal, primary),
        remaining: moneyString(remainingTotal, primary),
        before_records: moneyString(beforeRecordsTotal, primary),
        monthly_average: moneyString(yearTotal.dividedBy(12), primary),
        current_month:
          currentIndex < 0 ? null : moneyString(householdTotals[currentIndex]!, primary),
        next_payment_date: nextPaymentDate,
      },
      realized,
      future_fx: serializeFutureFx(secondaryFuture),
      missing_fx: [...missingFx].sort(),
    };
  }

  private buildRealized(
    income: Awaited<ReturnType<ScheduleService['loadIncome']>>,
    months: readonly string[],
    converter: FxConverter,
    settings: ScheduleSettings,
    missingFx: Set<Currency>
  ): ScheduleYearResponse['realized'] {
    const primary = converter.primary;
    const gainCategories = new Set(settings.capital_gain_category_ids);
    const passive = new Map<string, { name: string; months: Decimal[] }>();
    const gains = new Map<string, { name: string; months: Decimal[] }>();
    const passiveIncome = emptyTotals();

    for (const row of income) {
      const index = months.indexOf(row.month);
      const isGain = gainCategories.has(row.category_id);
      const isPassive = row.source_type === 'passive' && !isGain;
      if (index < 0 || (!isGain && !isPassive)) continue;

      const currency = row.currency as Currency;
      const rate = converter.rateFor(currency, row.month);
      if (!rate) {
        missingFx.add(currency);
        continue;
      }
      // Rounded per month and currency first, as the holding cells are, so rows add up to totals
      const amount = roundMoney(toDecimal(row.cents).dividedBy(100).times(rate.rate), primary);
      if (isPassive) passiveIncome[index] = passiveIncome[index]!.plus(amount);
      if (isPassive && row.linked === 1) continue;

      const target = isGain ? gains : passive;
      const entry = target.get(row.category_id) ?? {
        name: row.category_name,
        months: emptyTotals(),
      };
      target.set(row.category_id, entry);
      entry.months[index] = entry.months[index]!.plus(amount);
    }

    const rows = (source: typeof passive): ScheduleRealizedRow[] =>
      [...source.entries()]
        .sort(([, a], [, b]) => a.name.localeCompare(b.name))
        .map(([categoryId, entry]) => ({
          category_id: categoryId,
          name: entry.name,
          ...totalsRow(entry.months, primary),
        }));
    const sumOf = (source: typeof passive) =>
      [...source.values()].reduce<Decimal[]>(
        (total, entry) => total.map((value, index) => value.plus(entry.months[index]!)),
        emptyTotals()
      );

    return {
      passive: rows(passive),
      passive_totals: totalsRow(sumOf(passive), primary),
      gains: rows(gains),
      gains_totals: totalsRow(sumOf(gains), primary),
      passive_income_totals: totalsRow(passiveIncome, primary),
    };
  }

  // -------------------------------------------------------------------------
  // -------------------------------------------------------------------------

  /** Recurring bills and installments per month of a calendar year, by arithmetic from templates. */
  async getExpensesYear(
    workspaceId: string,
    request: { year?: number } = {},
    now: Date = new Date()
  ): Promise<ExpenseScheduleResponse> {
    const [recorded, converter] = await Promise.all([
      this.recordedMonths(workspaceId, now),
      this.exchangeRates.getConverter(workspaceId),
    ]);
    const year = request.year ?? Number(recorded.current.slice(0, 4));
    const months = yearMonths(year);
    const primary = converter.primary;
    const windowEnd = lastDayOfMonth(months[11]!);
    const { recurringTemplates, categories } = this.schema;

    // Completed templates stay in: a loan paid off in March still cost money in January
    const templates = await this.typedDb
      .select({ template: recurringTemplates, intent: categories.intent })
      .from(recurringTemplates)
      .leftJoin(categories, eq(categories.id, recurringTemplates.category_id))
      .where(
        and(
          eq(recurringTemplates.workspace_id, workspaceId),
          eq(recurringTemplates.type, 'expense'),
          inArray(recurringTemplates.status, ['active', 'paused', 'completed'])
        )
      )
      .orderBy(asc(recurringTemplates.name));

    const missingFx = new Set<Currency>();
    const totals = emptyTotals();
    const groupTotals = { installment: emptyTotals(), bill: emptyTotals() };
    const groupCounts = { installment: 0, bill: 0 };
    const ending: ExpenseScheduleResponse['ending'] = [];
    const rows: ExpenseScheduleRow[] = [];

    for (const { template, intent } of templates) {
      const currency = template.currency as Currency;
      const isInstallment = template.is_installment && template.total_occurrences !== null;
      const kind = isInstallment ? 'installment' : 'bill';
      const amount = toDecimal(template.amount);
      const future = this.futureRateFor(currency, converter, recorded.current);
      const perMonth = months.map(() => ({
        amount: ZERO,
        due: false,
        installment_number: null as number | null,
        is_last: false,
      }));
      let endMonth: string | null = null;

      for (let offset = 0; ; offset += 1) {
        const dueDate = calculateDueDate(
          template.start_date,
          template.day_of_month,
          offset,
          template.frequency,
          template.interval_count
        );
        if (dueDate > windowEnd) break;
        // A template that was closed by hand, with no end in its terms, has no payment ahead
        if (template.status === 'completed' && dueDate > recorded.today) break;
        const occurrenceNumber = template.starting_occurrence_number + offset;
        if (!shouldGenerateOccurrence(template, occurrenceNumber, dueDate)) break;
        const isLast = isInstallment && occurrenceNumber === template.total_occurrences;
        if (isLast) endMonth = monthOfDate(dueDate);

        const index = months.indexOf(monthOfDate(dueDate));
        if (index < 0) continue;
        const cell = perMonth[index]!;
        cell.amount = cell.amount.plus(amount);
        cell.due = true;
        if (isInstallment) {
          cell.installment_number = occurrenceNumber;
          cell.is_last = isLast;
        }
      }
      if (!perMonth.some((cell) => cell.due)) continue;

      let totalConverted = ZERO;
      const serialized = perMonth.map((cell, index) => {
        if (!cell.due) {
          return {
            month: months[index]!,
            amount: null,
            converted: null,
            installment_number: null,
            is_last: false,
          };
        }
        const month = months[index]!;
        const rate =
          currency === primary
            ? toDecimal(1)
            : isMonthClosed(month, recorded)
              ? (converter.rateFor(currency, month)?.rate ?? null)
              : (future?.rate ?? null);
        const converted = rate === null ? null : roundMoney(cell.amount.times(rate), primary);
        if (converted === null) {
          missingFx.add(currency);
        } else {
          totalConverted = totalConverted.plus(converted);
          // A paused template stays visible but is not money anyone expects to pay
          if (template.status !== 'paused') {
            totals[index] = totals[index]!.plus(converted);
            groupTotals[kind][index] = groupTotals[kind][index]!.plus(converted);
          }
        }
        return {
          month,
          amount: moneyString(cell.amount, currency),
          converted: converted === null ? null : moneyString(converted, primary),
          installment_number: cell.installment_number,
          is_last: cell.is_last,
        };
      });

      groupCounts[kind] += 1;
      const monthlyRate = currency === primary ? toDecimal(1) : (future?.rate ?? null);
      const monthlyConverted = monthlyRate === null ? ZERO : amount.times(monthlyRate);
      if (isInstallment && endMonth !== null && months.includes(endMonth)) {
        ending.push({
          name: template.name,
          end_month: endMonth,
          monthly_freed: moneyString(monthlyConverted, primary),
          annual_freed: moneyString(monthlyConverted.times(12), primary),
        });
      }
      rows.push({
        template_id: template.id,
        name: template.name,
        kind,
        currency,
        status: template.status,
        counts_toward_burn: countsTowardBurn(intent),
        months: serialized,
        total_converted: moneyString(totalConverted, primary),
        installment:
          isInstallment && endMonth !== null
            ? {
                total: template.total_occurrences!,
                end_month: endMonth,
                monthly_converted: moneyString(monthlyConverted, primary),
              }
            : null,
      });
    }

    const secondaryFuture = converter.secondary
      ? this.futureRateFor(converter.secondary, converter, recorded.current)
      : null;
    return {
      year,
      currency: primary,
      current_month: recorded.current,
      months: months.map((month) => ({ month, closed: isMonthClosed(month, recorded) })),
      rows,
      groups: (['installment', 'bill'] as const)
        .filter((kind) => groupCounts[kind] > 0)
        .map((kind) => ({
          kind,
          count: groupCounts[kind],
          ...totalsRow(groupTotals[kind], primary),
        })),
      totals: totalsRow(totals, primary),
      ending,
      future_fx: serializeFutureFx(secondaryFuture),
      missing_fx: [...missingFx].sort(),
    };
  }

  // -------------------------------------------------------------------------
  // -------------------------------------------------------------------------

  /**
   * Scheduled income and counted recurring expenses per month from `from`, across year ends.
   * Each year comes from `getYear` and `getExpensesYear`, so cells keep their one-value rule.
   */
  async getMonthRange(
    workspaceId: string,
    request: { from: string; months: number },
    now: Date = new Date()
  ): Promise<ScheduleMonthRange> {
    const months = monthRange(request.from, addMonths(request.from, request.months - 1));
    const years = [...new Set(months.map((month) => Number(month.slice(0, 4))))];
    const [incomeYears, expenseYears] = await Promise.all([
      Promise.all(years.map((year) => this.getYear(workspaceId, { year }, now))),
      Promise.all(years.map((year) => this.getExpensesYear(workspaceId, { year }, now))),
    ]);
    const first = incomeYears[0]!;
    const primary = first.currency;
    const at = (month: string) => ({
      year: years.indexOf(Number(month.slice(0, 4))),
      index: Number(month.slice(5)) - 1,
    });

    // A holding counts only if it is held or pays inside the run, not elsewhere in its years
    const activeGroups = new Set<string>();
    months.forEach((month) => {
      const { year, index } = at(month);
      for (const holding of incomeYears[year]!.holdings) {
        const cell = holding.cells[index];
        if (cell && (cell.held || cell.amount !== null)) activeGroups.add(holding.instrument_group);
      }
    });
    const groups = INSTRUMENT_GROUPS.filter((group) => activeGroups.has(group)).map((group) => ({
      instrument_group: group,
      months: months.map((month) => {
        const { year, index } = at(month);
        const row = incomeYears[year]!.groups.find((entry) => entry.instrument_group === group);
        return row?.months[index] ?? '0';
      }),
    }));

    const bills = months.map(() => ZERO);
    const installments = months.map(() => ZERO);
    // Only amounts inside the window: a year's own list also names months and income outside it
    const missingFx = new Set<Currency>();
    months.forEach((month, position) => {
      const { year, index } = at(month);
      for (const holding of incomeYears[year]!.holdings) {
        const cell = holding.cells[index];
        if (cell && cell.amount !== null && cell.converted === null)
          missingFx.add(holding.currency);
      }
      for (const row of expenseYears[year]!.rows) {
        if (row.status === 'paused' || !row.counts_toward_burn) continue;
        const cell = row.months[index];
        if (!cell || cell.amount === null) continue;
        if (cell.converted === null) {
          missingFx.add(row.currency);
          continue;
        }
        const target = row.kind === 'installment' ? installments : bills;
        target[position] = target[position]!.plus(toDecimal(cell.converted));
      }
    });

    return {
      currency: primary,
      current_month: first.current_month,
      months,
      closed: months.map((month) => {
        const { year, index } = at(month);
        return incomeYears[year]!.months[index]?.closed ?? false;
      }),
      income: {
        groups,
        totals: months.map((month) => {
          const { year, index } = at(month);
          return incomeYears[year]!.totals.months[index] ?? '0';
        }),
      },
      expenses: {
        bills: bills.map((amount) => moneyString(amount, primary)),
        installments: installments.map((amount) => moneyString(amount, primary)),
      },
      has_holdings: activeGroups.size > 0,
      future_fx: first.future_fx,
      missing_fx: [...missingFx].sort(),
    };
  }
}
