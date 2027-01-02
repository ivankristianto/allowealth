import { describe, expect, it } from 'bun:test';
import { buildReportUrl, REPORT_SECTION_PATHS } from './report-state';

describe('report-state helpers', () => {
  describe('buildReportUrl', () => {
    it('preserves filters when switching report sections', () => {
      expect(
        buildReportUrl('/reports/income', {
          range: 'yearly',
          period: '2026',
          currency: 'USD',
          userId: 'usr_1',
        })
      ).toBe('/reports/income?range=yearly&period=2026&currency=USD&user_id=usr_1');
    });

    it('omits optional params when not provided', () => {
      expect(
        buildReportUrl('/reports', {
          range: 'monthly',
          period: '2026-02',
        })
      ).toBe('/reports?range=monthly&period=2026-02');
    });
  });

  describe('REPORT_SECTION_PATHS', () => {
    it('maps sections to correct paths', () => {
      expect(REPORT_SECTION_PATHS.overview).toBe('/reports');
      expect(REPORT_SECTION_PATHS.expenses).toBe('/reports/expenses');
      expect(REPORT_SECTION_PATHS.income).toBe('/reports/income');
    });
  });
});
