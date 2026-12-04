/** Income report page: summary, sources, members and a paged transaction history. */

import { renderReportRegion, renderReportSummary } from './ReportsRenderer.client';
import {
  createReportPage,
  openCategoryDrillDown,
  type ReportPageController,
} from './report-page.client';

type IncomeRegion = 'summary' | 'sources' | 'members' | 'history';

const history = {
  page: 1,
  pageSize: 25,
  sourceType: undefined as string | undefined,
  categoryId: undefined as string | undefined,
};

function handleHistoryPageClick(
  event: MouseEvent,
  controller: ReportPageController<IncomeRegion>
): void {
  const btn = (event.target as HTMLElement).closest('[data-history-page]');
  if (!btn || btn.hasAttribute('disabled')) return;

  const direction = btn.getAttribute('data-history-page');
  if (direction === 'next') {
    history.page++;
  } else if (direction === 'prev' && history.page > 1) {
    history.page--;
  }

  void controller.refresh('history', ['history'], {
    announce: `Transaction history page ${history.page} loaded`,
    loadError: 'Failed to load transaction history.',
  });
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
  extendParams: (params) => {
    params.set('page', history.page.toString());
    params.set('pageSize', history.pageSize.toString());
    if (history.sourceType) params.set('source_type', history.sourceType);
    if (history.categoryId) params.set('category_id', history.categoryId);
  },
  onStateReset: () => {
    history.page = 1;
  },
  clickHandlers: [openCategoryDrillDown, handleHistoryPageClick],
});
