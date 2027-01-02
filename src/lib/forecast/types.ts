import type { Currency } from '@/lib/constants/currency';

/**
 * Forecast Calculation Types
 *
 * Type definitions for wealth trajectory forecasting and projections.
 * Used across forecast utilities, API endpoints, and components.
 */

/**
 * Single month data point in the forecast
 */
export interface ForecastDataPoint {
  /** Month key in YYYY-MM format */
  key: string;
  /** Display label for the month (e.g., "Jan 2026") */
  dateLabel: string;
  forecastBalance: number;
  forecastInterest: number;
  /** Actual balance from historical data (null if future month) */
  realBalance: number | null;
  /** Actual interest from historical data (null if future month) */
  realInterest: number | null;
}

export interface ForecastInput {
  /** Monthly contribution amount in the active workspace currency */
  monthlyTopup: number;
  /** Annual percentage yield (e.g., 7 for 7%) */
  annualRate: number;
  /** Number of years to forecast (default: 10) */
  years: number;
}

export interface ForecastResult {
  /** Array of monthly data points (months = years * 12) */
  dataPoints: ForecastDataPoint[];
  summary: {
    /** Target balance at end of forecast period */
    year10Target: number;
    /** Total interest earned over forecast period */
    totalInterest: number;
    /** Growth multiple (final / initial) */
    growthMultiple: number;
    /** Current total account value */
    currentTotal: number;
  };
  input: ForecastInput;
}

export interface HistoricalDataPoint {
  /** Date in YYYY-MM-DD format or timestamp */
  date: string | Date;
  /** Account balance at this date */
  amount: number;
}

/**
 * Account with history for aggregation
 */
export interface AccountWithHistory {
  balance: number;
  currency: Currency;
  /** Optional account classification used to exclude debt from wealth forecasting */
  accountClass?: string;
  /** Historical balance records */
  history?: HistoricalDataPoint[];
}

export interface MonthlyHistoricalData {
  /** Month key in YYYY-MM format */
  key: string;
  /** Total balance across all accounts */
  balance: number;
  /** Interest earned (0 for historical data without interest tracking) */
  interest: number;
}

export interface ActualBalancePoint {
  key: string;
  dateLabel: string;
  actualBalance: number;
}

export interface ActualNetSavingsPoint {
  key: string;
  dateLabel: string;
  income: number;
  expenses: number;
  netSavings: number;
}

export interface PlannedBalancePoint {
  key: string;
  dateLabel: string;
  plannedBalance: number;
  forecastInterest: number;
}

export interface CurrentTrajectoryPoint {
  key: string;
  dateLabel: string;
  currentTrajectoryBalance: number;
}

export interface ForecastTimelinePoint {
  key: string;
  dateLabel: string;
  actualBalance: number | null;
  plannedBalance: number | null;
  currentTrajectoryBalance: number | null;
  forecastInterest: number | null;
  actualNetSavings: number | null;
  income: number | null;
  expenses: number | null;
}

export interface ForecastChartWindow {
  startIndex: number;
  endIndex: number;
  startKey: string | null;
  endKey: string | null;
  latestActualKey: string | null;
}

export interface ForecastYearBreakdownRow {
  year: number;
  yearLabel: string;
  plannedEndingBalance: number | null;
  actualEndingBalance: number | null;
  currentTrajectoryEndingBalance: number | null;
  forecastInterestTotal: number;
  actualNetSavingsTotal: number | null;
  months: ForecastTimelinePoint[];
}

export interface ForecastRealityCheckSummary {
  latestActualKey: string | null;
  latestActualBalance: number;
  plannedEndingBalance: number;
  currentTrajectoryEndingBalance: number;
  totalForecastInterest: number;
  trailingAverageNetSavings: number;
}

export interface ForecastAssumptions {
  monthlyTopup: number;
  annualRate: number;
}

export interface ForecastRealityCheckInput {
  accounts: AccountWithHistory[];
  timeZone: string;
  actualBalanceTimeline?: MonthlyHistoricalData[];
  actualNetSavings: Array<{
    key: string;
    income: number;
    expenses: number;
    netSavings: number;
  }>;
  monthlyTopup: number;
  annualRate: number;
  monthsBack?: number;
  monthsForward?: number;
}

export interface ForecastRealityCheckResult {
  timeline: ForecastTimelinePoint[];
  chartWindow: ForecastChartWindow;
  yearlyBreakdown: ForecastYearBreakdownRow[];
  summary: ForecastRealityCheckSummary;
}

export interface ForecastRealityCheckData extends ForecastRealityCheckResult {
  assumptions: ForecastAssumptions;
}
