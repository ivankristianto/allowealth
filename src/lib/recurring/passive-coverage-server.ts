/** Loads the passive income coverage section of /recurring/forecast. Server only. */
import { resolveFireRange, type FireRange } from '@/lib/fire/report-range';
import { createLogger } from '@/lib/logger';
import { getCurrentMonthISO } from '@/lib/utils/date';
import { analyticsService, scheduleService, workspaceMetaService } from '@/services';
import {
  COVERAGE_FORWARD_MONTHS,
  COVERAGE_LOOK_BACK_MONTHS,
  buildPassiveCoverage,
  coverageRangeStart,
  type CoverageView,
  type PassiveCoverage,
} from './passive-coverage';

const log = createLogger('passive-coverage');

export interface PassiveCoverageData {
  coverage: PassiveCoverage;
  /** The FIRE report's default range, which the average spending figure comes from. */
  spendingRange: FireRange;
}

export async function loadPassiveCoverage(
  workspaceId: string,
  view: CoverageView,
  now: Date = new Date()
): Promise<PassiveCoverageData> {
  const timeZone = await workspaceMetaService.getTimezone(workspaceId);
  const currentMonth = getCurrentMonthISO(timeZone);
  const spendingRange = resolveFireRange(new URLSearchParams(), currentMonth);
  const [range, fire] = await Promise.all([
    scheduleService.getMonthRange(
      workspaceId,
      {
        from: coverageRangeStart(currentMonth),
        months: COVERAGE_LOOK_BACK_MONTHS + COVERAGE_FORWARD_MONTHS,
      },
      now
    ),
    // Coverage still renders without the spending line when the FIRE summary fails
    analyticsService
      .getFireSummary(
        workspaceId,
        { start_date: spendingRange.start_date, end_date: spendingRange.end_date },
        now,
        { investmentPerformance: false }
      )
      .catch((error: unknown) => {
        log.error('FIRE summary for passive coverage failed', error);
        return null;
      }),
  ]);
  return {
    coverage: buildPassiveCoverage(range, {
      view,
      averageMonthlySpending: fire?.kpis.true_monthly_burn ?? null,
    }),
    spendingRange,
  };
}
