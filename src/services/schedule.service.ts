import { and, asc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import type Decimal from 'decimal.js';
import { nanoid } from 'nanoid';
import { safeParse } from 'valibot';
import { type Database, type IDatabase, getActiveSchema } from '@/db';
import { CacheTags, invalidateTags } from '@/lib/cache';
import type { Currency } from '@/lib/constants/currency';
import { INSTRUMENT_GROUPS } from '@/lib/constants/schedule';
import { WORKSPACE_META_KEYS } from '@/lib/constants/workspace-meta-keys';
import {
  SCHEDULE_SETTINGS_DEFAULTS,
  createRateStepSchema,
  linkReceiptSchema,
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
  type RateStep,
  type ReceiptCandidate,
  type ScheduleCell,
  type ScheduleHolding,
  type ScheduleOverride,
  type ScheduleRealizedRow,
  type ScheduleSettings,
  type ScheduleTotalsRow,
  type ScheduleYearResponse,
  type SetOverrideInput,
  type UpdateScheduleSettingsInput,
  type UpsertScheduleInput,
} from '@/lib/contracts/schedule';

import { ZERO, moneyString, rateString, toDecimal } from '@/lib/finance/money';
import { addMonths, isMonthKey, lastDayOfMonth, monthOfDate } from '@/lib/finance/months';
import {
  buildHoldingYear,
  estimatePaymentDate,
  isMonthClosed,
  paymentDayBasis,
  type RecordedMonths,
} from '@/lib/finance/schedule';
import { calculateDueDate, shouldGenerateOccurrence } from '@/lib/utils/recurring-dates';
import { normalizeAmount } from '@/lib/validation/amount';
import { sumExactMoneyCents } from './base/money-sql';
import { parseInput } from './base/parse-input';
import { ExchangeRateService, type FxConverter } from './exchange-rate.service';
import { ScheduleServiceError, ServiceErrorCode } from './service-errors';
import { WorkspaceMetaService } from './workspace-meta.service';

type ScheduleRow = typeof import('@/db').accountSchedules.$inferSelect;

interface FutureFx {
  currency: Currency;
  rate: Decimal;
  /** The stored month the rate came from; null for the workspace default. */
  month: string | null;
  source: 'latest_month_end' | 'workspace_default';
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
  };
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

/**
 * Investment schedules: coupon terms per holding account, hand edits, rate changes and the
 * links from income transactions to the holding that paid them. Nothing computed is stored;
 * `getYear` runs the schedule math on every read.
 */
export class ScheduleService {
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

  private async requireAccount(workspaceId: string, accountId: string) {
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
  // Settings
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
  // One holding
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
    await this.requireAccount(workspaceId, accountId);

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

  /** Remove a schedule with its hand edits, rate changes and receipt links. */
  async remove(workspaceId: string, accountId: string): Promise<boolean> {
    const { accountSchedules, accountScheduleOverrides, accountRateSteps, scheduleReceipts } =
      this.schema;
    if (!(await this.findSchedule(workspaceId, accountId))) return false;
    const overrides = accountScheduleOverrides;
    await this.typedDb
      .delete(overrides)
      .where(and(eq(overrides.workspace_id, workspaceId), eq(overrides.account_id, accountId)));
    await this.typedDb
      .delete(accountRateSteps)
      .where(
        and(
          eq(accountRateSteps.workspace_id, workspaceId),
          eq(accountRateSteps.account_id, accountId)
        )
      );
    await this.typedDb
      .delete(scheduleReceipts)
      .where(
        and(
          eq(scheduleReceipts.workspace_id, workspaceId),
          eq(scheduleReceipts.account_id, accountId)
        )
      );
    await this.typedDb
      .delete(accountSchedules)
      .where(
        and(
          eq(accountSchedules.workspace_id, workspaceId),
          eq(accountSchedules.account_id, accountId)
        )
      );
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

  /**
   * Passive income transactions in the holding's currency dated in `month` or the month after
   * (a late payment), that are free or already linked to this holding.
   */
  async listReceiptCandidates(
    workspaceId: string,
    accountId: string,
    month: string
  ): Promise<ReceiptCandidate[]> {
    const account = await this.requireAccount(workspaceId, accountId);
    await this.requireSchedule(workspaceId, accountId);
    const { transactions, categories, accounts, scheduleReceipts } = this.schema;

    const rows = await this.typedDb
      .select({
        id: transactions.id,
        date: sql<string>`strftime('%Y-%m-%d', ${transactions.transaction_date}, 'unixepoch')`,
        amount: transactions.amount,
        currency: transactions.currency,
        description: transactions.description,
        landing_account: accounts.name,
        category: categories.name,
        linked_account_id: scheduleReceipts.account_id,
      })
      .from(transactions)
      .innerJoin(categories, eq(categories.id, transactions.category_id))
      .innerJoin(accounts, eq(accounts.id, transactions.account_id))
      .leftJoin(scheduleReceipts, eq(scheduleReceipts.transaction_id, transactions.id))
      .where(
        and(
          eq(transactions.workspace_id, workspaceId),
          eq(transactions.type, 'income'),
          eq(transactions.currency, account.currency),
          eq(categories.income_source_type, 'passive'),
          gte(transactions.transaction_date, new Date(`${month}-01T00:00:00.000Z`)),
          lte(
            transactions.transaction_date,
            new Date(`${lastDayOfMonth(addMonths(month, 1))}T23:59:59.999Z`)
          ),
          isNull(transactions.deleted_at)
        )
      )
      .orderBy(asc(transactions.transaction_date));

    return rows
      .filter((row) => row.linked_account_id === null || row.linked_account_id === accountId)
      .map((row) => ({
        transaction_id: row.id,
        date: row.date,
        amount: row.amount,
        currency: row.currency as Currency,
        description: row.description,
        landing_account: row.landing_account,
        category: row.category,
        linked: row.linked_account_id === accountId,
      }));
  }

  /** Mark an income transaction as a payout of a holding. */
  async linkReceipt(
    workspaceId: string,
    userId: string,
    input: LinkReceiptInput
  ): Promise<{ transaction_id: string; account_id: string }> {
    const valid = parseInput(linkReceiptSchema, input);
    const account = await this.requireAccount(workspaceId, valid.account_id);
    await this.requireSchedule(workspaceId, valid.account_id);

    const { transactions, categories, scheduleReceipts } = this.schema;
    const [transaction] = await this.typedDb
      .select({
        type: transactions.type,
        currency: transactions.currency,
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
    // Anything else would show income in the grid that the FIRE passive income figure leaves out
    if (transaction.type !== 'income' || transaction.source_type !== 'passive') {
      throw new ScheduleServiceError(
        ServiceErrorCode.VALIDATION_ERROR,
        'Only an income transaction in a passive category can be linked to a holding'
      );
    }
    if (transaction.currency !== account.currency) {
      throw new ScheduleServiceError(
        ServiceErrorCode.VALIDATION_ERROR,
        `The receipt must be in the holding's currency (${account.currency})`
      );
    }

    const inserted = await this.typedDb
      .insert(scheduleReceipts)
      .values({
        transaction_id: valid.transaction_id,
        account_id: valid.account_id,
        workspace_id: workspaceId,
        created_by_user_id: userId,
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
    return { transaction_id: valid.transaction_id, account_id: valid.account_id };
  }

  async unlinkReceipt(workspaceId: string, transactionId: string): Promise<boolean> {
    const { scheduleReceipts } = this.schema;
    const deleted = await this.typedDb
      .delete(scheduleReceipts)
      .where(
        and(
          eq(scheduleReceipts.transaction_id, transactionId),
          eq(scheduleReceipts.workspace_id, workspaceId)
        )
      )
      .returning({ transaction_id: scheduleReceipts.transaction_id });
    if (deleted.length > 0) await this.touch(workspaceId);
    return deleted.length > 0;
  }

  // -------------------------------------------------------------------------
  // The year grid
  // -------------------------------------------------------------------------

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

  /** Income per month, currency and category for a year, split into linked and not linked. */
  private async loadIncome(workspaceId: string, year: number, ownerId: string | undefined) {
    const { transactions, categories, scheduleReceipts } = this.schema;
    const month = sql<string>`strftime('%Y-%m', ${transactions.transaction_date}, 'unixepoch')`;
    const linked = sql<number>`CASE WHEN ${scheduleReceipts.transaction_id} IS NULL THEN 0 ELSE 1 END`;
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
      .where(
        and(
          eq(transactions.workspace_id, workspaceId),
          eq(transactions.type, 'income'),
          gte(transactions.transaction_date, new Date(`${year}-01-01T00:00:00.000Z`)),
          lte(transactions.transaction_date, new Date(`${year}-12-31T23:59:59.999Z`)),
          isNull(transactions.deleted_at),
          ownerId === undefined ? undefined : eq(transactions.created_by_user_id, ownerId)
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
    const primary = converter.primary;
    const {
      accounts,
      users,
      accountSchedules,
      accountScheduleOverrides,
      accountRateSteps,
      scheduleReceipts,
      transactions,
    } = this.schema;

    const receiptMonth = sql<string>`strftime('%Y-%m', ${transactions.transaction_date}, 'unixepoch')`;
    const [owners, holdingRows, overrides, steps, receipts, income, lastReceipts] =
      await Promise.all([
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
              gte(accountScheduleOverrides.month, months[0]!),
              lte(accountScheduleOverrides.month, months[11]!)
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
            cents: sumExactMoneyCents(transactions.amount),
          })
          .from(scheduleReceipts)
          .innerJoin(transactions, eq(transactions.id, scheduleReceipts.transaction_id))
          .where(
            and(
              eq(scheduleReceipts.workspace_id, workspaceId),
              gte(transactions.transaction_date, new Date(`${year}-01-01T00:00:00.000Z`)),
              lte(transactions.transaction_date, new Date(`${year}-12-31T23:59:59.999Z`)),
              isNull(transactions.deleted_at)
            )
          )
          .groupBy(scheduleReceipts.account_id, receiptMonth),
        this.loadIncome(workspaceId, year, request.ownerId),
        this.typedDb
          .select({
            account_id: scheduleReceipts.account_id,
            date: sql<string>`strftime('%Y-%m-%d', MAX(${transactions.transaction_date}), 'unixepoch')`,
          })
          .from(scheduleReceipts)
          .innerJoin(transactions, eq(transactions.id, scheduleReceipts.transaction_id))
          .where(
            and(eq(scheduleReceipts.workspace_id, workspaceId), isNull(transactions.deleted_at))
          )
          .groupBy(scheduleReceipts.account_id),
      ]);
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
            .filter((receipt) => receipt.account_id === accountId)
            .map((receipt) => [receipt.month, toDecimal(receipt.cents).dividedBy(100).toFixed()])
        ),
        isClosed: (month) => isMonthClosed(month, recorded),
        storedRate: (month) => converter.rateFor(currency, month)?.rate ?? null,
        assumedRate: futureFor(currency)?.rate ?? null,
      });

      // A holding shows only in the years it was held or paid something
      if (!cells.some((cell) => cell.held || cell.amount !== null)) return [];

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
      const lastReceiptDate = lastReceiptByAccount.get(accountId) ?? null;
      const serialized = cells.map((cell, index): ScheduleCell => {
        if (cell.basis === 'missed') missedCount += 1;
        const showsSchedule = cell.basis === 'scheduled' || cell.basis === 'override';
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
            else remainingTotal = remainingTotal.plus(cell.converted);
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

    return {
      year,
      currency: primary,
      current_month: recorded.current,
      months: months.map((month) => ({ month, closed: isMonthClosed(month, recorded) })),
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
        expected: moneyString(receivedTotal.plus(remainingTotal), primary),
        received: moneyString(receivedTotal, primary),
        remaining: moneyString(remainingTotal, primary),
        monthly_average: moneyString(receivedTotal.plus(remainingTotal).dividedBy(12), primary),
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
      const amount = toDecimal(row.cents).dividedBy(100).times(rate.rate);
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
  // Expenses for a calendar year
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
    const { recurringTemplates } = this.schema;

    // Completed templates stay in: a loan paid off in March still cost money in January
    const templates = await this.typedDb
      .select()
      .from(recurringTemplates)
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

    for (const template of templates) {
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
        const converted = rate === null ? null : cell.amount.times(rate);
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
}
