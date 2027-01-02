import { createReportPage, openCategoryDrillDown } from './report-page.client';
import { openMemberReport } from '@/lib/reporting/member-links.client';
import { renderReportCharts } from './ReportsRenderer.client';

createReportPage({
  selector: '[data-report-page="members"]',
  endpoint: '/api/reports/members',
  regions: { members: { render: renderReportCharts } },
  clickHandlers: [openCategoryDrillDown, openMemberReport],
  messages: {
    updated: 'member spending updated',
    loadError: 'Failed to load member spending. Please try again.',
  },
});
