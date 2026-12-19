import { and, asc, desc, eq, gte, lte, or, type SQL } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { type Database, type IDatabase, getActiveSchema, runTransaction } from '@/db';
import { CacheTags, invalidateTags } from '@/lib/cache';
import type { Currency } from '@/lib/constants/currency';
import {
  listExchangeRatesQuerySchema,
  upsertExchangeRatesRequestSchema,
  type ExchangeRate,
  type ExchangeRateInput,
  type ExchangeRatePairSummary,
  type ListExchangeRatesQuery,
  type ListExchangeRatesResponse,
} from '@/lib/contracts/fire-analytics';
import {
  IDENTITY_RATE,
  applyRate,
  invertRates,
  latestRate,
  medianRate,
  resolveMonthlyRate,
  type MedianRate,
  type MonthlyRate,
  type ResolvedRate,
} from '@/lib/finance/fx';
import { rateString, reportedRateString, roundMoney, type DecimalInput } from '@/lib/finance/money';
import { parseInput } from './base/parse-input';
import { FireSettingsService } from './fire-settings.service';
import { AnalyticsServiceError, ServiceErrorCode } from './service-errors';
import { WorkspaceMetaService } from './workspace-meta.service';

type ExchangeRateRow = typeof import('@/db').exchangeRates.$inferSelect;

/**
 * Converts any currency into the workspace's primary currency.
 *
 * A month without a stored rate uses the closest earlier month, then the closest later one.
 * With no stored rate at all, the secondary currency uses the workspace `default_fx_rate`
 * and every other currency is unconvertible (null).
 */
export interface FxConverter {
  primary: Currency;
  secondary: Currency | null;
  rateFor(currency: Currency, month: string): ResolvedRate | null;
  /** The most recent stored rate at or before `asOfMonth`. */
  latestFor(currency: Currency, asOfMonth?: string): ResolvedRate | null;
  /** Median of the stored rates in the 12 months ending at `endMonth`. */
  medianFor(currency: Currency, endMonth: string): MedianRate | null;
}

function toContract(row: ExchangeRateRow): ExchangeRate {
  return {
    id: row.id,
    base_currency: row.base_currency as Currency,
    quote_currency: row.quote_currency as Currency,
    month: row.month,
    rate: row.rate,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
  };
}

export class ExchangeRateService {
  private meta: WorkspaceMetaService;
  private fireSettings: FireSettingsService;

  constructor(private db: IDatabase) {
    this.meta = new WorkspaceMetaService(db);
    this.fireSettings = new FireSettingsService(db);
  }

  private get schema() {
    return getActiveSchema();
  }

  private get typedDb() {
    return this.db as unknown as Database;
  }

  /** Stored rates, newest month first, with a latest and 12-month median per pair. */
  async list(
    workspaceId: string,
    query: ListExchangeRatesQuery = {}
  ): Promise<ListExchangeRatesResponse> {
    const filters = parseInput(listExchangeRatesQuerySchema, query);
    const table = this.schema.exchangeRates;
    const conditions: SQL[] = [eq(table.workspace_id, workspaceId)];
    if (filters.base_currency) conditions.push(eq(table.base_currency, filters.base_currency));
    if (filters.quote_currency) conditions.push(eq(table.quote_currency, filters.quote_currency));
    if (filters.start_month) conditions.push(gte(table.month, filters.start_month));
    if (filters.end_month) conditions.push(lte(table.month, filters.end_month));

    const rows = await this.typedDb
      .select()
      .from(table)
      .where(and(...conditions))
      .orderBy(desc(table.month), asc(table.base_currency), asc(table.quote_currency));
    const settings = await this.fireSettings.get(workspaceId);

    const byPair = new Map<string, ExchangeRateRow[]>();
    for (const row of rows) {
      const key = `${row.base_currency}/${row.quote_currency}`;
      byPair.set(key, [...(byPair.get(key) ?? []), row]);
    }
    const pairs: ExchangeRatePairSummary[] = [...byPair.values()].map((pairRows) => {
      const newest = pairRows[0]!;
      const median = medianRate(pairRows, newest.month);
      return {
        base_currency: newest.base_currency as Currency,
        quote_currency: newest.quote_currency as Currency,
        latest: { month: newest.month, rate: newest.rate },
        median_12m: median && {
          rate: rateString(median.rate),
          end_month: newest.month,
          months_used: median.months_used,
          source: median.source,
        },
      };
    });

    return { rates: rows.map(toContract), pairs, default_fx_rate: settings.default_fx_rate };
  }

  /** Insert or replace rates by pair and month in one transaction. */
  async upsertMany(
    workspaceId: string,
    userId: string,
    rates: ExchangeRateInput[]
  ): Promise<ExchangeRate[]> {
    const { rates: valid } = parseInput(upsertExchangeRatesRequestSchema, { rates });
    const keys = valid.map((rate) => `${rate.base_currency}/${rate.quote_currency}/${rate.month}`);
    if (new Set(keys).size !== keys.length) {
      throw new AnalyticsServiceError(
        ServiceErrorCode.VALIDATION_ERROR,
        'The same currency pair and month appears more than once'
      );
    }
    // Checks the workspace exists before anything is written
    await this.meta.getWorkspaceCurrencies(workspaceId);

    const table = this.schema.exchangeRates;
    const now = new Date();
    const saved = runTransaction(this.db, (tx) =>
      valid.map((rate) =>
        tx
          .insert(table)
          .values({
            id: nanoid(),
            workspace_id: workspaceId,
            created_by_user_id: userId,
            base_currency: rate.base_currency,
            quote_currency: rate.quote_currency,
            month: rate.month,
            rate: rateString(rate.rate),
            created_at: now,
            updated_at: now,
          })
          .onConflictDoUpdate({
            target: [table.workspace_id, table.base_currency, table.quote_currency, table.month],
            set: { rate: rateString(rate.rate), updated_at: now },
          })
          .returning()
          .get()
      )
    );

    await invalidateTags([CacheTags.workspace(workspaceId)]);
    return saved.map(toContract);
  }

  async upsert(
    workspaceId: string,
    userId: string,
    rate: ExchangeRateInput
  ): Promise<ExchangeRate> {
    const [saved] = await this.upsertMany(workspaceId, userId, [rate]);
    return saved!;
  }

  /** Delete one stored rate. Returns false when it does not exist in this workspace. */
  async delete(workspaceId: string, id: string): Promise<boolean> {
    const table = this.schema.exchangeRates;
    const deleted = await this.typedDb
      .delete(table)
      .where(and(eq(table.id, id), eq(table.workspace_id, workspaceId)))
      .returning({ id: table.id });
    if (deleted.length > 0) await invalidateTags([CacheTags.workspace(workspaceId)]);
    return deleted.length > 0;
  }

  /** Stored base→quote rates, using inverted quote→base rows when the pair is stored that way. */
  private async loadPair(workspaceId: string, base: Currency, quote: Currency) {
    const table = this.schema.exchangeRates;
    const rows = await this.typedDb
      .select({
        base_currency: table.base_currency,
        month: table.month,
        rate: table.rate,
      })
      .from(table)
      .where(
        and(
          eq(table.workspace_id, workspaceId),
          or(
            and(eq(table.base_currency, base), eq(table.quote_currency, quote)),
            and(eq(table.base_currency, quote), eq(table.quote_currency, base))
          )
        )
      );
    const direct = rows.filter((row) => row.base_currency === base);
    return direct.length > 0 ? direct : invertRates(rows);
  }

  /** The workspace fallback for this pair: `default_fx_rate` is secondary → primary. */
  private async defaultRateFor(workspaceId: string, base: Currency, quote: Currency) {
    const [{ primary, secondary }, settings] = await Promise.all([
      this.meta.getWorkspaceCurrencies(workspaceId),
      this.fireSettings.get(workspaceId),
    ]);
    if (!settings.default_fx_rate || !secondary) return null;
    if (base === secondary && quote === primary) return settings.default_fx_rate;
    if (base === primary && quote === secondary) {
      return invertRates([{ month: '', rate: settings.default_fx_rate }])[0]!;
    }
    return null;
  }

  /** Rate for one month, with the fallback order described on `resolveMonthlyRate`. */
  async getRateForMonth(
    workspaceId: string,
    base: Currency,
    quote: Currency,
    month: string
  ): Promise<ResolvedRate | null> {
    if (base === quote) return IDENTITY_RATE;
    const [rates, fallback] = await Promise.all([
      this.loadPair(workspaceId, base, quote),
      this.defaultRateFor(workspaceId, base, quote),
    ]);
    return resolveMonthlyRate(rates, month, fallback);
  }

  /** The most recent stored rate (at or before `asOfMonth` when given), else the default. */
  async getLatestRate(
    workspaceId: string,
    base: Currency,
    quote: Currency,
    asOfMonth?: string
  ): Promise<ResolvedRate | null> {
    if (base === quote) return IDENTITY_RATE;
    const [rates, fallback] = await Promise.all([
      this.loadPair(workspaceId, base, quote),
      this.defaultRateFor(workspaceId, base, quote),
    ]);
    return latestRate(rates, null, asOfMonth) ?? latestRate(rates, fallback);
  }

  /** Median of the stored rates in the 12 months ending at `endMonth`, else the default. */
  async getMedianRate(
    workspaceId: string,
    base: Currency,
    quote: Currency,
    endMonth: string
  ): Promise<MedianRate | null> {
    if (base === quote) return { rate: IDENTITY_RATE.rate, source: 'median', months_used: 0 };
    const [rates, fallback] = await Promise.all([
      this.loadPair(workspaceId, base, quote),
      this.defaultRateFor(workspaceId, base, quote),
    ]);
    return medianRate(rates, endMonth, fallback);
  }

  /** Convert an amount at `month`'s rate, rounded to the target currency's reporting precision. */
  async convert(
    workspaceId: string,
    input: { amount: DecimalInput; from: Currency; to: Currency; month: string }
  ): Promise<{ amount: string; rate: string; source: ResolvedRate['source'] }> {
    const resolved = await this.getRateForMonth(workspaceId, input.from, input.to, input.month);
    if (!resolved) {
      throw new AnalyticsServiceError(
        ServiceErrorCode.NOT_FOUND,
        `No exchange rate from ${input.from} to ${input.to}. Add a monthly rate or set a default rate.`,
        404
      );
    }
    return {
      amount: roundMoney(applyRate(input.amount, resolved), input.to).toFixed(),
      rate: reportedRateString(resolved.rate),
      source: resolved.source,
    };
  }

  /** Load every rate into the primary currency once, for services that convert many amounts. */
  async getConverter(workspaceId: string): Promise<FxConverter> {
    const [{ primary, secondary }, settings] = await Promise.all([
      this.meta.getWorkspaceCurrencies(workspaceId),
      this.fireSettings.get(workspaceId),
    ]);
    const table = this.schema.exchangeRates;
    const rows = await this.typedDb
      .select({
        base_currency: table.base_currency,
        quote_currency: table.quote_currency,
        month: table.month,
        rate: table.rate,
      })
      .from(table)
      .where(
        and(
          eq(table.workspace_id, workspaceId),
          or(eq(table.quote_currency, primary), eq(table.base_currency, primary))
        )
      );

    const direct = new Map<string, MonthlyRate[]>();
    const inverse = new Map<string, MonthlyRate[]>();
    for (const row of rows) {
      const isDirect = row.quote_currency === primary;
      const target = isDirect ? direct : inverse;
      const currency = isDirect ? row.base_currency : row.quote_currency;
      target.set(currency, [...(target.get(currency) ?? []), row]);
    }
    const ratesFor = (currency: Currency): MonthlyRate[] =>
      direct.get(currency) ?? invertRates(inverse.get(currency) ?? []);
    const fallbackFor = (currency: Currency) =>
      currency === secondary ? settings.default_fx_rate : null;

    return {
      primary,
      secondary,
      rateFor: (currency, month) =>
        currency === primary
          ? IDENTITY_RATE
          : resolveMonthlyRate(ratesFor(currency), month, fallbackFor(currency)),
      latestFor: (currency, asOfMonth) => {
        if (currency === primary) return IDENTITY_RATE;
        const rates = ratesFor(currency);
        const fallback = fallbackFor(currency);
        return latestRate(rates, null, asOfMonth) ?? latestRate(rates, fallback);
      },
      medianFor: (currency, endMonth) =>
        currency === primary
          ? { rate: IDENTITY_RATE.rate, source: 'median', months_used: 0 }
          : medianRate(ratesFor(currency), endMonth, fallbackFor(currency)),
    };
  }
}
