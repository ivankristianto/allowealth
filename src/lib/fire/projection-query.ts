import type { WithdrawalRate } from '@/lib/contracts/fire-analytics';
import { AMOUNT_PATTERN } from '@/lib/validation/amount';

/** The simulator's request to GET /api/reports/fire/projection. No money math: values pass through. */

export const PROJECTION_ENDPOINT = '/api/reports/fire/projection';
/** Slider and typing changes wait this long, so a drag asks once it settles. */
export const PROJECTION_DEBOUNCE_MS = 150;

export interface SimulatorControls {
  realReturnPct: string;
  deployExcessCash: boolean;
  redirectRolloffs: boolean;
  /** As typed, formatting stripped. Anything that is not a plain amount counts as no trim. */
  annualTrim: string;
}

export interface ComparisonControls {
  stopWorkYears: number;
  partTimeIncome: string;
  withdrawal: WithdrawalRate;
}

export function projectionQuery(
  range: { startDate: string; endDate: string },
  controls: SimulatorControls,
  comparison: ComparisonControls | null = null
): URLSearchParams {
  return new URLSearchParams({
    start_date: range.startDate,
    end_date: range.endDate,
    real_return_pct: controls.realReturnPct,
    deploy_excess_cash: String(controls.deployExcessCash),
    redirect_rolloffs: String(controls.redirectRolloffs),
    annual_trim: AMOUNT_PATTERN.test(controls.annualTrim) ? controls.annualTrim : '0',
    ...(comparison && {
      stop_work_years: String(comparison.stopWorkYears),
      part_time_income: comparison.partTimeIncome,
      withdrawal: comparison.withdrawal,
    }),
  });
}
