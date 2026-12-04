/** Reports overview page: summary, charts, wealth and preview cards. */

import {
  renderReportCharts,
  renderReportRegion,
  renderReportSummary,
} from './ReportsRenderer.client';
import { createReportPage } from './report-page.client';

createReportPage({
  selector: '[data-report-page="overview"]',
  endpoint: '/api/reports',
  regions: {
    summary: { render: renderReportSummary },
    charts: { render: renderReportCharts },
    wealth: { render: renderReportRegion },
    previews: { render: renderReportRegion },
  },
  messages: {
    updated: 'overview data updated',
    loadError: 'Failed to load overview data. Please try again.',
  },
});
