/** Expenses report page: summary, charts, category table and member table. */

import {
  renderReportCharts,
  renderReportRegion,
  renderReportSummary,
} from './ReportsRenderer.client';
import { createReportPage, openCategoryDrillDown } from './report-page.client';
import { openMemberReport } from '@/lib/reporting/member-links.client';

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
  clickHandlers: [openCategoryDrillDown, openMemberReport],
});
