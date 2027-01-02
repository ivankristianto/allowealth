import { and, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import { type Database, type IDatabase, getActiveSchema } from '@/db';
import type { Currency } from '@/lib/constants/currency';
import {
  ASSET_CLASSES,
  INVESTABLE_ASSET_CLASSES,
  STALE_ACCOUNT_DAYS,
  fireProjectionRequestSchema,
  fireSummaryRequestSchema,
  monthlySummaryRequestSchema,
  nextDepositRequestSchema,
  type AppliedFxRate,
  type AssetClass,
  type DateRange,
  type FireProjectionRequest,
  type FireProjectionResponse,
  type FireSummaryRequest,
  type FireSummaryResponse,
  type InstallmentRolloff,
  type MonthlySummaryRequest,
  type MonthlySummaryResponse,
  type NetWorthBreakdownResponse,
  type NextDepositRequest,
  type NextDepositResponse,
  type StaleAccount,
} from '@/lib/contracts/fire-analytics';
import type { CategoryIntent } from '@/lib/enums';
import { countsTowardBurn } from '@/lib/fire/category-intent';
import { buildFireProjection } from '@/lib/fire/report-view';
import { buildNextDeposit } from '@/lib/finance/next-deposit';
import { assetClassOf } from '@/lib/finance/asset-class';
import {
  computeFireKpis,
  summarizeCashflow,
  type CashflowSummary,
  type CashflowTotal,
} from '@/lib/finance/cashflow';
import {
  freedAnnualBurn,
  installmentProgress,
  installmentTotals,
  monthlyEquivalent,
} from '@/lib/finance/installments';
import {
  ZERO,
  moneyString,
  moneyStringsSummingTo,
  percentOf,
  percentString,
  reportedRateString,
  storedAmountString,
  toDecimal,
} from '@/lib/finance/money';
import {
  addMonths,
  daysBetween,
  firstDayOfMonth,
  lastDayOfMonth,
  monthOfDate,
  monthRange,
} from '@/lib/finance/months';
import { applyRate } from '@/lib/finance/fx';
import type { AccountType } from '@/lib/types/account';
import { getCurrentDateISO } from '@/lib/utils/date';
import { parseInput } from './base/parse-input';
import { sumExactMoneyCents } from './base/money-sql';
import { AccountCashflowService } from './account-cashflow.service';
import { ExchangeRateService, type FxConverter } from './exchange-rate.service';
import { FireSettingsService } from './fire-settings.service';
import { WorkspaceMetaService } from './workspace-meta.service';
import type Decimal from 'decimal.js';

const DEFAULT_RANGE_MONTHS = 12;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

interface ClassTotals {
  total: Decimal;
  account_count: number;
  by_currency: Map<Currency, { amount: Decimal; converted: Decimal | null; account_count: number }>;
}

interface CurrencyTotals {
  assets: Decimal;
  debt: Decimal;
  assets_converted: Decimal | null;
  debt_converted: Decimal | null;
}

export interface AnalyticsOptions {
  investmentPerformance?: boolean;
}

/**
 * Read-only aggregations behind the FIRE report and the analytics MCP tools. REST routes and
 * MCP tools call the same methods and return what they return, unchanged.
 */
export class AnalyticsService {
  private meta: WorkspaceMetaService;
  private exchangeRates: ExchangeRateService;
  private fireSettings: FireSettingsService;
  private cashflows: AccountCashflowService;

  constructor(private db: IDatabase) {
    this.meta = new WorkspaceMetaService(db);
    this.exchangeRates = new ExchangeRateService(db);
    this.fireSettings = new FireSettingsService(db);
    this.cashflows = new AccountCashflowService(db);
  }

  private get schema() {
    return getActiveSchema();
  }

  private get typedDb() {
    return this.db as unknown as Database;
  }

  /** Income and expense per month, currency and category. Transfers are left out by type. */
  private async loadCashflowTotals(
    workspaceId: string,
    range: DateRange
  ): Promise<CashflowTotal[]> {
    const { transactions, categories } = this.schema;
    // Transaction dates are stored as UTC midnight of the workspace calendar day
    const month = sql<string>`strftime('%Y-%m', ${transactions.transaction_date}, 'unixepoch')`;

    const rows = await this.typedDb
      .select({
        month,
        type: transactions.type,
        currency: transactions.currency,
        category_id: transactions.category_id,
        category_name: categories.name,
        intent: categories.intent,
        income_source_type: categories.income_source_type,
        cents: sumExactMoneyCents(transactions.amount),
      })
      .from(transactions)
      .leftJoin(categories, eq(categories.id, transactions.category_id))
      .where(
        and(
          eq(transactions.workspace_id, workspaceId),
          inArray(transactions.type, ['income', 'expense']),
          gte(transactions.transaction_date, new Date(`${range.start_date}T00:00:00.000Z`)),
          lte(transactions.transaction_date, new Date(`${range.end_date}T23:59:59.999Z`)),
          isNull(transactions.deleted_at)
        )
      )
      .groupBy(month, transactions.type, transactions.currency, transactions.category_id);

    return rows.map((row) => ({
      month: row.month,
      type: row.type as 'income' | 'expense',
      currency: row.currency as Currency,
      category_id: row.category_id,
      category_name: row.category_name,
      intent: row.intent as CategoryIntent | null,
      income_source_type: row.income_source_type,
      total: toDecimal(row.cents).dividedBy(100).toFixed(),
    }));
  }

  private toRange(startDate: string, endDate: string): DateRange {
    return {
      start_date: startDate,
      end_date: endDate,
      months: monthRange(monthOfDate(startDate), monthOfDate(endDate)).length,
    };
  }

  private async summarizeRange(
    workspaceId: string,
    range: DateRange,
    converter: FxConverter
  ): Promise<CashflowSummary> {
    const rows = await this.loadCashflowTotals(workspaceId, range);
    return summarizeCashflow({
      rows,
      months: monthRange(monthOfDate(range.start_date), monthOfDate(range.end_date)),
      reportCurrency: converter.primary,
      secondaryCurrency: converter.secondary,
      rateFor: converter.rateFor,
    });
  }

  /** Monthly income, gross spend, pass-through, forced savings, net burn and savings rate. */
  async getMonthlySummary(
    workspaceId: string,
    request: MonthlySummaryRequest
  ): Promise<MonthlySummaryResponse> {
    const { start_date, end_date } = parseInput(monthlySummaryRequestSchema, request);
    const range = this.toRange(start_date, end_date);
    const converter = await this.exchangeRates.getConverter(workspaceId);
    const summary = await this.summarizeRange(workspaceId, range, converter);

    return {
      range,
      currency: converter.primary,
      months: summary.months,
      totals: summary.totals,
      missing_fx: summary.missing_fx,
    };
  }

  /** Balances by asset class and currency at the latest spot rate, with stale-account flags. */
  async getNetWorthBreakdown(
    workspaceId: string,
    now: Date = new Date(),
    { investmentPerformance = true }: AnalyticsOptions = {}
  ): Promise<NetWorthBreakdownResponse> {
    const [timeZone, converter] = await Promise.all([
      this.meta.getTimezone(workspaceId),
      this.exchangeRates.getConverter(workspaceId),
    ]);
    return this.buildNetWorth(
      workspaceId,
      getCurrentDateISO(timeZone, now),
      timeZone,
      converter,
      investmentPerformance
    );
  }

  private async buildNetWorth(
    workspaceId: string,
    today: string,
    timeZone: string,
    converter: FxConverter,
    investmentPerformance: boolean
  ): Promise<NetWorthBreakdownResponse> {
    const { accounts } = this.schema;
    const [rows, performance] = await Promise.all([
      this.typedDb
        .select({
          id: accounts.id,
          name: accounts.name,
          type: accounts.type,
          currency: accounts.currency,
          balance: accounts.balance,
          last_updated: accounts.last_updated,
        })
        .from(accounts)
        .where(
          and(
            eq(accounts.workspace_id, workspaceId),
            eq(accounts.status, 'active'),
            isNull(accounts.deleted_at)
          )
        ),
      investmentPerformance
        ? this.cashflows.buildPerformance(workspaceId, { today, timeZone, converter })
        : null,
    ]);

    const primary = converter.primary;
    const currentMonth = monthOfDate(today);
    const classes = new Map<AssetClass, ClassTotals>();
    const currencies = new Map<Currency, CurrencyTotals>();
    const fxRates = new Map<Currency, AppliedFxRate>();
    const missing = new Set<Currency>();
    const stale: StaleAccount[] = [];
    let totalAssets = ZERO;
    let totalDebt = ZERO;

    for (const account of rows) {
      const currency = account.currency as Currency;
      const assetClass = assetClassOf(account.type as AccountType);
      const balance = toDecimal(account.balance);
      const rate = converter.latestFor(currency, currentMonth);
      const converted = rate ? applyRate(balance, rate) : null;

      if (!rate) missing.add(currency);
      else if (currency !== primary) {
        fxRates.set(currency, {
          base_currency: currency,
          quote_currency: primary,
          rate: reportedRateString(rate.rate),
          source: rate.source,
          source_month: rate.source_month,
        });
      }

      const exposure = currencies.get(currency) ?? {
        assets: ZERO,
        debt: ZERO,
        assets_converted: rate ? ZERO : null,
        debt_converted: rate ? ZERO : null,
      };
      currencies.set(currency, exposure);

      if (assetClass === 'debt') {
        exposure.debt = exposure.debt.plus(balance);
        if (converted) {
          exposure.debt_converted = (exposure.debt_converted ?? ZERO).plus(converted);
          totalDebt = totalDebt.plus(converted);
        }
      } else {
        exposure.assets = exposure.assets.plus(balance);
        const classTotals = classes.get(assetClass) ?? {
          total: ZERO,
          account_count: 0,
          by_currency: new Map(),
        };
        classes.set(assetClass, classTotals);
        classTotals.account_count += 1;
        const inCurrency = classTotals.by_currency.get(currency) ?? {
          amount: ZERO,
          converted: rate ? ZERO : null,
          account_count: 0,
        };
        classTotals.by_currency.set(currency, inCurrency);
        inCurrency.amount = inCurrency.amount.plus(balance);
        inCurrency.account_count += 1;
        if (converted) {
          inCurrency.converted = (inCurrency.converted ?? ZERO).plus(converted);
          classTotals.total = classTotals.total.plus(converted);
          exposure.assets_converted = (exposure.assets_converted ?? ZERO).plus(converted);
          totalAssets = totalAssets.plus(converted);
        }
      }

      // Both ends in the workspace calendar: a UTC day would flag a morning update a day early
      const lastUpdated = getCurrentDateISO(timeZone, account.last_updated);
      const daysSinceUpdate = Math.max(daysBetween(lastUpdated, today), 0);
      if (daysSinceUpdate > STALE_ACCOUNT_DAYS) {
        stale.push({
          id: account.id,
          name: account.name,
          type: account.type,
          asset_class: assetClass,
          currency,
          balance: storedAmountString(balance),
          last_updated: lastUpdated,
          days_since_update: daysSinceUpdate,
        });
      }
    }

    const share = (part: Decimal | null) => {
      const pct = part === null ? null : percentOf(part, totalAssets);
      return pct === null ? null : percentString(pct);
    };
    const classTotal = (assetClass: AssetClass) => classes.get(assetClass)?.total ?? ZERO;
    const investable = INVESTABLE_ASSET_CLASSES.reduce(
      (total, assetClass) => total.plus(classTotal(assetClass)),
      ZERO
    );

    const shownClasses = ASSET_CLASSES.filter((assetClass) => classes.has(assetClass));
    const classAmounts = moneyStringsSummingTo(
      shownClasses.map((assetClass) => classTotal(assetClass)),
      totalAssets,
      primary
    );
    const exposures = [...currencies.entries()].sort(([a], [b]) => a.localeCompare(b));
    const currencyAmounts = moneyStringsSummingTo(
      exposures.map(([, totals]) => totals.assets_converted ?? ZERO),
      totalAssets,
      primary
    );

    return {
      as_of: today,
      currency: primary,
      fx_rates: [...fxRates.values()].sort((a, b) =>
        a.base_currency.localeCompare(b.base_currency)
      ),
      total_assets: moneyString(totalAssets, primary),
      total_debt: moneyString(totalDebt, primary),
      net_worth: moneyString(totalAssets.minus(totalDebt), primary),
      liquid_cash: moneyString(classTotal('cash'), primary),
      investable: moneyString(investable, primary),
      by_asset_class: shownClasses.map((assetClass, index) => {
        const totals = classes.get(assetClass)!;
        return {
          asset_class: assetClass,
          total: classAmounts[index]!,
          pct_of_assets: share(totals.total),
          account_count: totals.account_count,
          by_currency: [...totals.by_currency.entries()]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([currency, amounts]) => ({
              currency,
              amount: storedAmountString(amounts.amount),
              amount_converted:
                amounts.converted === null ? null : moneyString(amounts.converted, primary),
              account_count: amounts.account_count,
            })),
        };
      }),
      by_currency: exposures.map(([currency, totals], index) => ({
        currency,
        assets: storedAmountString(totals.assets),
        debt: storedAmountString(totals.debt),
        assets_converted: totals.assets_converted === null ? null : currencyAmounts[index]!,
        debt_converted:
          totals.debt_converted === null ? null : moneyString(totals.debt_converted, primary),
        pct_of_assets: share(totals.assets_converted),
      })),
      stale_threshold_days: STALE_ACCOUNT_DAYS,
      stale_accounts: stale.sort((a, b) => b.days_since_update - a.days_since_update),
      account_rows_withheld: false,
      investment_performance: performance?.asset_classes ?? [],
      missing_fx: [...new Set([...missing, ...(performance?.missing_fx ?? [])])].sort(),
    };
  }

  /** Active installments with what is left to pay and the burn their end frees. */
  private async loadInstallmentRolloffs(
    workspaceId: string,
    today: string,
    converter: FxConverter
  ): Promise<InstallmentRolloff[]> {
    const { recurringTemplates, recurringOccurrences, categories } = this.schema;
    const templates = await this.typedDb
      .select({
        id: recurringTemplates.id,
        name: recurringTemplates.name,
        installment_label: recurringTemplates.installment_label,
        category_id: recurringTemplates.category_id,
        category_name: categories.name,
        intent: categories.intent,
        currency: recurringTemplates.currency,
        amount: recurringTemplates.amount,
        frequency: recurringTemplates.frequency,
        interval_count: recurringTemplates.interval_count,
        start_date: recurringTemplates.start_date,
        end_date: recurringTemplates.end_date,
        day_of_month: recurringTemplates.day_of_month,
        total_occurrences: recurringTemplates.total_occurrences,
        starting_occurrence_number: recurringTemplates.starting_occurrence_number,
        confirmed: sql<number>`COALESCE(SUM(CASE WHEN ${recurringOccurrences.status} = 'confirmed' THEN 1 ELSE 0 END), 0)`,
        skipped: sql<number>`COALESCE(SUM(CASE WHEN ${recurringOccurrences.status} = 'skipped' THEN 1 ELSE 0 END), 0)`,
      })
      .from(recurringTemplates)
      .innerJoin(categories, eq(categories.id, recurringTemplates.category_id))
      .leftJoin(recurringOccurrences, eq(recurringOccurrences.template_id, recurringTemplates.id))
      .where(
        and(
          eq(recurringTemplates.workspace_id, workspaceId),
          eq(recurringTemplates.is_installment, true),
          eq(recurringTemplates.type, 'expense'),
          eq(recurringTemplates.status, 'active')
        )
      )
      .groupBy(recurringTemplates.id);

    const primary = converter.primary;
    const currentMonth = monthOfDate(today);
    const rolloffs: InstallmentRolloff[] = [];

    for (const template of templates) {
      if (!template.total_occurrences) continue;
      const progress = installmentProgress(
        { ...template, total_occurrences: template.total_occurrences },
        { confirmed: Number(template.confirmed), skipped: Number(template.skipped) },
        today
      );
      if (progress.remaining_occurrences === 0) continue;
      // A stored row could still carry a start date this cannot place; leave it out, do not fail
      if (!ISO_DAY.test(progress.end_date)) continue;

      const currency = template.currency as Currency;
      const rate = converter.latestFor(currency, currentMonth);
      const monthly = rate
        ? applyRate(
            monthlyEquivalent(template.amount, template.frequency, template.interval_count),
            rate
          )
        : null;

      rolloffs.push({
        template_id: template.id,
        name: template.name,
        installment_label: template.installment_label,
        category_id: template.category_id,
        category_name: template.category_name,
        currency,
        amount: storedAmountString(template.amount),
        frequency: template.frequency,
        interval_count: template.interval_count,
        total_occurrences: template.total_occurrences,
        ...progress,
        monthly_amount: monthly === null ? null : moneyString(monthly, primary),
        freed_annual_burn: monthly === null ? null : moneyString(freedAnnualBurn(monthly), primary),
        counts_toward_burn: countsTowardBurn(template.intent),
      });
    }

    return rolloffs.sort(
      (a, b) => a.end_date.localeCompare(b.end_date) || a.name.localeCompare(b.name)
    );
  }

  /** The simulator's year-by-year projection, from the FIRE summary of the same range. */
  async getFireProjection(
    workspaceId: string,
    request: FireProjectionRequest,
    now: Date = new Date()
  ): Promise<FireProjectionResponse> {
    const valid = parseInput(fireProjectionRequestSchema, request);
    const summary = await this.getFireSummary(
      workspaceId,
      { start_date: valid.start_date, end_date: valid.end_date },
      now,
      { investmentPerformance: false }
    );
    return buildFireProjection(
      summary,
      {
        realReturnPct: valid.real_return_pct,
        deployExcessCash: valid.deploy_excess_cash === 'true',
        redirectRolloffs: valid.redirect_rolloffs === 'true',
        annualTrim: valid.annual_trim,
      },
      {
        stopWorkIndex:
          valid.stop_work_years === undefined ? undefined : Number(valid.stop_work_years),
        partTimeIncome: valid.part_time_income,
        withdrawal: valid.withdrawal,
      }
    );
  }

  async getNextDeposit(
    workspaceId: string,
    request: NextDepositRequest = {},
    now: Date = new Date()
  ): Promise<NextDepositResponse> {
    const { deposit } = parseInput(nextDepositRequestSchema, request);
    const [netWorth, settings, monthlyTopup] = await Promise.all([
      this.getNetWorthBreakdown(workspaceId, now, { investmentPerformance: false }),
      this.fireSettings.get(workspaceId),
      deposit === undefined ? this.meta.getSavedForecastMonthlyTopup(workspaceId) : null,
    ]);
    return buildNextDeposit({
      netWorth,
      targetMix: settings.target_mix,
      deposit: deposit ?? monthlyTopup ?? '0',
    });
  }

  /** The FIRE report: KPIs, monthly burn, categories, allocation and installment roll-offs. */
  async getFireSummary(
    workspaceId: string,
    request: FireSummaryRequest = {},
    now: Date = new Date(),
    { investmentPerformance = true }: AnalyticsOptions = {}
  ): Promise<FireSummaryResponse> {
    const validRequest = parseInput(fireSummaryRequestSchema, request);
    const [timeZone, converter, settings] = await Promise.all([
      this.meta.getTimezone(workspaceId),
      this.exchangeRates.getConverter(workspaceId),
      this.fireSettings.get(workspaceId),
    ]);
    const today = getCurrentDateISO(timeZone, now);

    const currentMonth = monthOfDate(today);
    const range =
      validRequest.start_date && validRequest.end_date
        ? this.toRange(validRequest.start_date, validRequest.end_date)
        : this.toRange(
            firstDayOfMonth(addMonths(currentMonth, -DEFAULT_RANGE_MONTHS)),
            lastDayOfMonth(addMonths(currentMonth, -1))
          );

    const [summary, netWorth, installmentRolloffs] = await Promise.all([
      this.summarizeRange(workspaceId, range, converter),
      this.buildNetWorth(workspaceId, today, timeZone, converter, investmentPerformance),
      this.loadInstallmentRolloffs(workspaceId, today, converter),
    ]);

    const missing = new Set<Currency>([...summary.missing_fx, ...netWorth.missing_fx]);
    for (const rolloff of installmentRolloffs) {
      if (rolloff.monthly_amount === null) missing.add(rolloff.currency);
    }

    return {
      range,
      as_of: today,
      currency: converter.primary,
      secondary_currency: converter.secondary,
      settings,
      months_averaged: summary.months_averaged,
      first_active_month: summary.first_active_month,
      fx_rates: netWorth.fx_rates,
      kpis: computeFireKpis({
        totals: summary.totals,
        monthCount: summary.months_averaged,
        currency: converter.primary,
        netWorth: netWorth.net_worth,
        investable: netWorth.investable,
        liquidCash: netWorth.liquid_cash,
        settings,
      }),
      monthly: summary.months,
      categories: summary.categories,
      allocation: {
        total_assets: netWorth.total_assets,
        by_asset_class: netWorth.by_asset_class.map((entry) => ({
          asset_class: entry.asset_class,
          amount: entry.total,
          pct: entry.pct_of_assets,
        })),
        by_currency: netWorth.by_currency.map((entry) => ({
          currency: entry.currency,
          amount: entry.assets,
          amount_converted: entry.assets_converted,
          pct: entry.pct_of_assets,
        })),
      },
      investment_performance: netWorth.investment_performance,
      installment_rolloffs: installmentRolloffs,
      installment_totals: installmentTotals(installmentRolloffs, converter.primary),
      missing_fx: [...missing].sort(),
    };
  }
}
