import type { Currency } from '@/lib/constants/currency';
import type { PerfCollector } from '@/lib/perf';
import { getCurrentDateISO, getDatePartsInTimeZone, MONTH_NAMES_SHORT } from '@/lib/utils/date';
import { dashboardService, workspaceMetaService } from '@/services';
import type { CurrencyAmount } from './dashboard.service';

export interface DashboardViewInput {
  workspaceId: string;
  requestedCurrency?: string | null;
  perf?: PerfCollector;
  now?: Date;
}

export type DashboardView = Awaited<ReturnType<typeof loadDashboardView>>;

function toNumericTotals(rows: CurrencyAmount[]): Array<{ currency: Currency; amount: number }> {
  return rows.map(({ currency, amount }) => ({ currency, amount: Number(amount) }));
}

export async function loadDashboardView({
  workspaceId,
  requestedCurrency,
  perf,
  now = new Date(),
}: DashboardViewInput) {
  const [timezone, { primary, secondary }] = await Promise.all([
    workspaceMetaService.getTimezone(workspaceId),
    workspaceMetaService.getWorkspaceCurrencies(workspaceId),
  ]);
  const { year, month } = getDatePartsInTimeZone(timezone, now);
  const currency = [primary, secondary].find((option) => option === requestedCurrency) ?? primary;
  const data = await dashboardService.getDashboardData(workspaceId, month, year, currency, perf);

  return {
    currency,
    summary: {
      spent: data.monthlySpent.total,
      budgetedSpent: data.monthlySpent.budgetedTotal,
      budget: data.monthlySpent.budget,
      income: data.monthlyIncome.total,
      topSpending: data.topSpending,
      currency,
      periodLabel: `${MONTH_NAMES_SHORT[month - 1]} ${year}`,
    },
    transactions: {
      transactions: data.recentTransactions,
      todayIso: getCurrentDateISO(timezone, now),
    },
    accounts: {
      accountTotals: toNumericTotals(data.totalAccounts.byCurrency),
      debtTotals: toNumericTotals(data.totalDebt.byCurrency),
      primaryCurrency: primary,
      secondaryCurrency: secondary,
    },
  };
}
