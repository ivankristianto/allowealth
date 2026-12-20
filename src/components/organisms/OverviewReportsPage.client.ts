/** Reports overview page: summary, charts, wealth and preview cards. */

import {
  renderReportCharts,
  renderReportRegion,
  renderReportSummary,
} from './ReportsRenderer.client';
import { createReportPage, openCategoryDrillDown } from './report-page.client';

createReportPage({
  selector: '[data-report-page="overview"]',
  endpoint: '/api/reports',
  regions: {
    summary: { render: renderReportSummary },
    charts: { render: renderReportCharts },
    previews: { render: renderReportRegion },
    wealth: { render: renderReportRegion },
  },
  clickHandlers: [openCategoryDrillDown],
  messages: {
    updated: 'overview data updated',
    loadError: 'Failed to load overview data. Please try again.',
  },
});
