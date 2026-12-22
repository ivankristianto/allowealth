/** Income report page: summary, sources, members and a paged transaction history. */

import { renderReportRegion, renderReportSummary } from './ReportsRenderer.client';
import {
  createReportPage,
  openCategoryDrillDown,
  type ReportPageController,
} from './report-page.client';
import { holdPaginationFocus, pageFromClick } from '@/lib/ui/pagination.client';

type IncomeRegion = 'summary' | 'sources' | 'members' | 'history';

async function handleHistoryPageClick(
  event: MouseEvent,
  controller: ReportPageController<IncomeRegion>
): Promise<void> {
  const region = (event.target as HTMLElement).closest<HTMLElement>(
    '[data-island-region="history"]'
  );
  if (!region || region.inert) return;
  const page = pageFromClick(event, region);
  if (!page) return;

  const restoreFocus = holdPaginationFocus(region);
  await controller.refresh(
    'history',
    ['history'],
    {
      announce: `Transaction history page ${page} loaded`,
      loadError: 'Failed to load transaction history.',
    },
    { page: String(page) },
    { addHistoryEntry: true }
  );
  if (!region.inert) restoreFocus();
}

createReportPage<IncomeRegion>({
  selector: '[data-report-page="income"]',
  endpoint: '/api/reports/income',
  regions: {
    summary: { render: renderReportSummary },
    sources: { render: renderReportRegion },
    members: { render: renderReportRegion },
    history: { render: renderReportRegion },
  },
  messages: {
    updated: 'income report updated',
    loadError: 'Failed to load income data. Please try again.',
  },
  clickHandlers: [
    openCategoryDrillDown,
    (event, controller) => void handleHistoryPageClick(event, controller),
  ],
});
