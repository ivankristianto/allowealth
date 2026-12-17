/** Expenses report page: summary, charts, category table and member table. */

import {
  renderReportCharts,
  renderReportRegion,
  renderReportSummary,
} from './ReportsRenderer.client';
import {
  createReportPage,
  openCategoryDrillDown,
  type ReportPageController,
} from './report-page.client';
import { openMemberReport } from '@/lib/reporting/member-links.client';

function filterOverBudget(event: MouseEvent, controller: ReportPageController): void {
  const toggle = (event.target as HTMLElement).closest('[data-overbudget-filter-toggle]');
  const report = toggle?.closest('[data-report-page="expenses"]');
  if (!toggle || !report) return;

  const enabled = toggle.getAttribute('aria-pressed') !== 'true';
  toggle.setAttribute('aria-pressed', String(enabled));
  const rows = report.querySelectorAll<HTMLElement>('[data-over-budget]');
  let visibleCount = 0;
  for (const row of rows) {
    row.hidden = enabled && row.dataset.overBudget !== 'true';
    if (!row.hidden) visibleCount++;
  }
  const empty = report.querySelector<HTMLElement>('[data-over-budget-empty]');
  if (empty) empty.hidden = !enabled || visibleCount > 0;
  controller.remember();
}

createReportPage({
  selector: '[data-report-page="expenses"]',
  endpoint: '/api/reports/expenses',
  regions: {
    summary: { render: renderReportSummary },
    charts: { render: renderReportCharts },
    table: { render: renderReportRegion },
    members: { render: renderReportRegion },
  },
  messages: {
    updated: 'report data updated',
    loadError: 'Failed to load report data. Please try again.',
  },
  clickHandlers: [openCategoryDrillDown, openMemberReport, filterOverBudget],
});
