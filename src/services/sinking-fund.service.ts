import { and, asc, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import type Decimal from 'decimal.js';
import { nanoid } from 'nanoid';
import { type Database, type IDatabase, getActiveSchema } from '@/db';
import { CacheTags, invalidateTags } from '@/lib/cache';
import type { Currency } from '@/lib/constants/currency';
import {
  createSinkingFundSchema,
  updateSinkingFundSchema,
  type CreateSinkingFundInput,
  type SafeToSpendResponse,
  type SinkingFund,
  type UpdateSinkingFundInput,
} from '@/lib/contracts/fire-analytics';
import {
  ZERO,
  moneyString,
  percentOf,
  percentString,
  storedAmountString,
  toDecimal,
} from '@/lib/finance/money';
import { applyRate } from '@/lib/finance/fx';
import { monthOfDate } from '@/lib/finance/months';
import { reservedAmount, safeToSpend } from '@/lib/finance/sinking-funds';
import { normalizeAmount } from '@/lib/validation/amount';
import { parseInput } from './base/parse-input';
import { sumExactMoneyCents } from './base/money-sql';
import { ExchangeRateService } from './exchange-rate.service';
import { AnalyticsServiceError, ServiceErrorCode } from './service-errors';
import { WorkspaceMetaService } from './workspace-meta.service';

type SinkingFundRow = typeof import('@/db').sinkingFunds.$inferSelect;

const LIQUID_ACCOUNT_CLASS = 'liquid';

export class SinkingFundService {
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

  private async assertCurrencyAllowed(workspaceId: string, currency: Currency): Promise<void> {
    const { primary, secondary } = await this.meta.getWorkspaceCurrencies(workspaceId);
    if (currency !== primary && currency !== secondary) {
      throw new AnalyticsServiceError(
        ServiceErrorCode.VALIDATION_ERROR,
        `Currency '${currency}' is not configured for this workspace`
      );
    }
  }

  private async assertExpenseCategory(workspaceId: string, categoryId: string): Promise<void> {
    const { categories } = this.schema;
    const [category] = await this.typedDb
      .select({ type: categories.type })
      .from(categories)
      .where(and(eq(categories.id, categoryId), eq(categories.workspace_id, workspaceId)));
    if (!category) {
      throw new AnalyticsServiceError(
        ServiceErrorCode.CATEGORY_NOT_FOUND,
        'Category not found',
        404
      );
    }
    if (category.type !== 'expense') {
      throw new AnalyticsServiceError(
        ServiceErrorCode.INVALID_CATEGORY_TYPE,
        'A sinking fund can only be linked to an expense category'
      );
    }
  }

  private async findRow(workspaceId: string, id: string): Promise<SinkingFundRow | undefined> {
    const { sinkingFunds } = this.schema;
    const [row] = await this.typedDb
      .select()
      .from(sinkingFunds)
      .where(and(eq(sinkingFunds.id, id), eq(sinkingFunds.workspace_id, workspaceId)));
    return row;
  }

  /** Spend per linked category, currency and month, from the earliest fund start onward. */
  private async loadLinkedSpend(workspaceId: string, funds: readonly SinkingFundRow[]) {
    const linked = funds.filter((fund) => fund.linked_category_id !== null);
    if (linked.length === 0) return [];

    const { transactions } = this.schema;
    const earliestMonth = linked.map((fund) => fund.start_month).sort()[0]!;
    const month = sql<string>`strftime('%Y-%m', ${transactions.transaction_date}, 'unixepoch')`;
    return this.typedDb
      .select({
        category_id: transactions.category_id,
        currency: transactions.currency,
        month,
        cents: sumExactMoneyCents(transactions.amount),
      })
      .from(transactions)
      .where(
        and(
          eq(transactions.workspace_id, workspaceId),
          eq(transactions.type, 'expense'),
          inArray(transactions.category_id, [
            ...new Set(linked.map((fund) => fund.linked_category_id!)),
          ]),
          gte(transactions.transaction_date, new Date(`${earliestMonth}-01T00:00:00.000Z`)),
          isNull(transactions.deleted_at)
        )
      )
      .groupBy(transactions.category_id, transactions.currency, month);
  }

  private async withReserved(
    workspaceId: string,
    funds: readonly SinkingFundRow[],
    asOfMonth: string
  ): Promise<Array<SinkingFund & { reserved: Decimal }>> {
    const spend = await this.loadLinkedSpend(workspaceId, funds);

    return funds.map((fund) => {
      const spent = spend
        .filter(
          (row) =>
            row.category_id === fund.linked_category_id &&
            row.currency === fund.currency &&
            row.month >= fund.start_month &&
            row.month <= asOfMonth
        )
        .reduce((total, row) => total.plus(toDecimal(row.cents).dividedBy(100)), ZERO);
      const reserved = fund.is_active
        ? reservedAmount({
            target_amount: fund.target_amount,
            monthly_allocation: fund.monthly_allocation,
            start_month: fund.start_month,
            asOfMonth,
            spent,
          })
        : ZERO;
      const funded = percentOf(reserved, fund.target_amount);

      return {
        id: fund.id,
        name: fund.name,
        target_amount: fund.target_amount,
        monthly_allocation: fund.monthly_allocation,
        currency: fund.currency as Currency,
        linked_category_id: fund.linked_category_id,
        start_month: fund.start_month,
        is_active: fund.is_active,
        reserved_amount: storedAmountString(reserved),
        spent_amount: storedAmountString(spent),
        pct_funded: funded === null ? null : percentString(funded),
        reserved,
      };
    });
  }

  private async listRows(workspaceId: string): Promise<SinkingFundRow[]> {
    const { sinkingFunds } = this.schema;
    return this.typedDb
      .select()
      .from(sinkingFunds)
      .where(eq(sinkingFunds.workspace_id, workspaceId))
      .orderBy(asc(sinkingFunds.name));
  }

  /** Every fund of the workspace with its reserved amount as of today. */
  async list(workspaceId: string, now: Date = new Date()): Promise<SinkingFund[]> {
    const today = await this.meta.getWorkspaceToday(workspaceId, now);
    const funds = await this.withReserved(
      workspaceId,
      await this.listRows(workspaceId),
      monthOfDate(today)
    );
    return funds.map(({ reserved: _reserved, ...fund }) => fund);
  }

  async create(
    workspaceId: string,
    userId: string,
    input: CreateSinkingFundInput,
    now: Date = new Date()
  ): Promise<SinkingFund> {
    const valid = parseInput(createSinkingFundSchema, input);
    await this.assertCurrencyAllowed(workspaceId, valid.currency);
    if (valid.linked_category_id) {
      await this.assertExpenseCategory(workspaceId, valid.linked_category_id);
    }
    const today = await this.meta.getWorkspaceToday(workspaceId, now);

    const id = nanoid();
    await this.typedDb.insert(this.schema.sinkingFunds).values({
      id,
      workspace_id: workspaceId,
      created_by_user_id: userId,
      name: valid.name,
      target_amount: normalizeAmount(valid.target_amount),
      monthly_allocation: normalizeAmount(valid.monthly_allocation),
      currency: valid.currency,
      linked_category_id: valid.linked_category_id ?? null,
      start_month: valid.start_month ?? monthOfDate(today),
    });
    await invalidateTags([CacheTags.workspace(workspaceId)]);

    return (await this.list(workspaceId, now)).find((fund) => fund.id === id)!;
  }

  /** Returns null when the fund does not exist in this workspace. */
  async update(
    workspaceId: string,
    id: string,
    input: UpdateSinkingFundInput,
    now: Date = new Date()
  ): Promise<SinkingFund | null> {
    const valid = parseInput(updateSinkingFundSchema, input);
    if (!(await this.findRow(workspaceId, id))) return null;
    if (valid.linked_category_id) {
      await this.assertExpenseCategory(workspaceId, valid.linked_category_id);
    }

    const { sinkingFunds } = this.schema;
    await this.typedDb
      .update(sinkingFunds)
      .set({
        ...(valid.name !== undefined && { name: valid.name }),
        ...(valid.target_amount !== undefined && {
          target_amount: normalizeAmount(valid.target_amount),
        }),
        ...(valid.monthly_allocation !== undefined && {
          monthly_allocation: normalizeAmount(valid.monthly_allocation),
        }),
        ...(valid.linked_category_id !== undefined && {
          linked_category_id: valid.linked_category_id,
        }),
        ...(valid.start_month !== undefined && { start_month: valid.start_month }),
        ...(valid.is_active !== undefined && { is_active: valid.is_active }),
        updated_at: new Date(),
      })
      .where(and(eq(sinkingFunds.id, id), eq(sinkingFunds.workspace_id, workspaceId)));
    await invalidateTags([CacheTags.workspace(workspaceId)]);

    return (await this.list(workspaceId, now)).find((fund) => fund.id === id) ?? null;
  }

  /** Returns false when the fund does not exist in this workspace. */
  async delete(workspaceId: string, id: string): Promise<boolean> {
    const { sinkingFunds } = this.schema;
    const deleted = await this.typedDb
      .delete(sinkingFunds)
      .where(and(eq(sinkingFunds.id, id), eq(sinkingFunds.workspace_id, workspaceId)))
      .returning({ id: sinkingFunds.id });
    if (deleted.length > 0) await invalidateTags([CacheTags.workspace(workspaceId)]);
    return deleted.length > 0;
  }

  /** Liquid cash minus what active sinking funds hold back, per currency and converted. */
  async getSafeToSpend(workspaceId: string, now: Date = new Date()): Promise<SafeToSpendResponse> {
    const [today, converter] = await Promise.all([
      this.meta.getWorkspaceToday(workspaceId, now),
      this.exchangeRates.getConverter(workspaceId),
    ]);
    const currentMonth = monthOfDate(today);
    const { accounts } = this.schema;

    const [liquidRows, funds] = await Promise.all([
      this.typedDb
        .select({ currency: accounts.currency, cents: sumExactMoneyCents(accounts.balance) })
        .from(accounts)
        .where(
          and(
            eq(accounts.workspace_id, workspaceId),
            eq(accounts.account_class, LIQUID_ACCOUNT_CLASS),
            eq(accounts.status, 'active'),
            isNull(accounts.deleted_at)
          )
        )
        .groupBy(accounts.currency),
      this.listRows(workspaceId).then((rows) => this.withReserved(workspaceId, rows, currentMonth)),
    ]);

    const perCurrency = new Map<Currency, { liquid: Decimal; reserved: Decimal }>();
    const entry = (currency: Currency) => {
      const existing = perCurrency.get(currency) ?? { liquid: ZERO, reserved: ZERO };
      perCurrency.set(currency, existing);
      return existing;
    };
    for (const row of liquidRows) {
      entry(row.currency as Currency).liquid = toDecimal(row.cents).dividedBy(100);
    }
    for (const fund of funds) {
      const totals = entry(fund.currency);
      totals.reserved = totals.reserved.plus(fund.reserved);
    }

    const primary = converter.primary;
    const missing = new Set<Currency>();
    let liquidTotal = ZERO;
    let reservedTotal = ZERO;
    for (const [currency, totals] of perCurrency) {
      const rate = converter.latestFor(currency, currentMonth);
      if (!rate) {
        missing.add(currency);
        continue;
      }
      liquidTotal = liquidTotal.plus(applyRate(totals.liquid, rate));
      reservedTotal = reservedTotal.plus(applyRate(totals.reserved, rate));
    }

    return {
      as_of: today,
      currency: primary,
      liquid_cash: moneyString(liquidTotal, primary),
      reserved: moneyString(reservedTotal, primary),
      safe_to_spend: moneyString(safeToSpend(liquidTotal, reservedTotal), primary),
      by_currency: [...perCurrency.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([currency, totals]) => ({
          currency,
          liquid_cash: storedAmountString(totals.liquid),
          reserved: storedAmountString(totals.reserved),
          safe_to_spend: storedAmountString(safeToSpend(totals.liquid, totals.reserved)),
        })),
      funds: funds.map(({ reserved: _reserved, ...fund }) => fund),
      missing_fx: [...missing].sort(),
    };
  }
}
