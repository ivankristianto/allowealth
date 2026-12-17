/** Income report page: summary, sources, members and a paged transaction history. */

import { renderReportRegion, renderReportSummary } from './ReportsRenderer.client';
import {
  createReportPage,
  openCategoryDrillDown,
  type ReportPageController,
} from './report-page.client';

type IncomeRegion = 'summary' | 'sources' | 'members' | 'history';

async function handleHistoryPageClick(
  event: MouseEvent,
  controller: ReportPageController<IncomeRegion>
): Promise<void> {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-history-page]');
  const table = button?.closest<HTMLElement>('[data-history-current-page]');
  const region = table?.parentElement;
  if (!button || button.disabled || !table || !region || region.inert) return;

  const direction = button.dataset.historyPage;
  const current = Number(table.dataset.historyCurrentPage);
  const page = current + (direction === 'next' ? 1 : -1);
  const hadFocus = document.activeElement === button;

  await controller.refresh(
    'history',
    ['history'],
    {
      announce: `Transaction history page ${page} loaded`,
      loadError: 'Failed to load transaction history.',
    },
    { page: String(page) }
  );
  if (hadFocus && document.activeElement === document.body && !region.inert) {
    const updatedPage = region.querySelector<HTMLElement>('[data-history-current-page]');
    if (Number(updatedPage?.dataset.historyCurrentPage) === page) {
      updatedPage?.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
    } else if (table.isConnected) {
      button.focus({ preventScroll: true });
    }
  }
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
