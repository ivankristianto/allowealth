import { accountService, reportService, workspaceMetaService } from '@/services';
import { aggregateAccountHistory, buildForecastRealityCheck } from './calculations';
import { logError } from '@/lib/logger';
import type { Currency } from '@/lib/constants/currency';
import type { AccountWithHistory, ForecastAssumptions, ForecastRealityCheckData } from './types';

function monthKeyToDateRange(monthKey: string): { startDate: Date; endDate: Date } {
  const [year, month] = monthKey.split('-').map(Number);
  return {
    startDate: new Date(year, month - 1, 1),
    endDate: new Date(year, month, 0, 23, 59, 59),
  };
}

export async function getForecastRealityCheckData(
  workspaceId: string
): Promise<ForecastRealityCheckData> {
  const [settings, timeZone] = await Promise.all([
    workspaceMetaService.getSettings(workspaceId),
    workspaceMetaService.getTimezone(workspaceId),
  ]);
  const assumptions = {
    monthlyTopup: settings.forecastMonthlyTopup,
    annualRate: settings.forecastAnnualRate,
  };

  const accountsWithHistory = await accountService.findAllWithHistoryForForecast(
    workspaceId,
    settings.currency
  );

  const forecastAccounts: AccountWithHistory[] = accountsWithHistory.map((account) => ({
    balance: parseFloat(account.balance),
    currency: settings.currency,
    accountClass: account.account_class,
    history: account.history,
  }));

  const actualBalanceTimeline = aggregateAccountHistory(forecastAccounts, timeZone);

  if (actualBalanceTimeline.length === 0) {
    return {
      assumptions,
      ...buildForecastRealityCheck({
        accounts: [],
        timeZone,
        actualBalanceTimeline: [],
        actualNetSavings: [],
        monthlyTopup: assumptions.monthlyTopup,
        annualRate: assumptions.annualRate,
      }),
    };
  }

  const firstHistoricalMonth = actualBalanceTimeline[0].key;
  const latestHistoricalMonth = actualBalanceTimeline[actualBalanceTimeline.length - 1].key;
  const { startDate } = monthKeyToDateRange(firstHistoricalMonth);
  const { endDate } = monthKeyToDateRange(latestHistoricalMonth);
  const actualNetSavingsByMonth = await reportService.getMonthlyNetSavingsByMonth(
    workspaceId,
    startDate,
    endDate,
    settings.currency
  );

  const actualNetSavings = Array.from(actualNetSavingsByMonth.entries()).map(([key, row]) => ({
    key,
    income: Number(row.income),
    expenses: Number(row.expenses),
    netSavings: Number(row.netSavings),
  }));

  return {
    assumptions,
    ...buildForecastRealityCheck({
      accounts: forecastAccounts,
      timeZone,
      actualBalanceTimeline,
      actualNetSavings,
      monthlyTopup: assumptions.monthlyTopup,
      annualRate: assumptions.annualRate,
    }),
  };
}

export interface ForecastPageData {
  forecast: ForecastRealityCheckData | null;
  error: string | null;
  currency: Currency;
  assumptions: ForecastAssumptions;
}

/** What /forecast paints, shared by the page's first paint and its island refresh. */
export async function loadForecastPage(workspaceId: string): Promise<ForecastPageData> {
  const settings = await workspaceMetaService.getSettings(workspaceId);
  const fallbackAssumptions = {
    monthlyTopup: settings.forecastMonthlyTopup,
    annualRate: settings.forecastAnnualRate,
  };
  try {
    const forecast = await getForecastRealityCheckData(workspaceId);
    return {
      forecast,
      error: null,
      currency: settings.currency,
      assumptions: forecast.assumptions,
    };
  } catch (error) {
    logError('Error loading forecast', error);
    return {
      forecast: null,
      error: 'Failed to load forecast data',
      currency: settings.currency,
      assumptions: fallbackAssumptions,
    };
  }
}
