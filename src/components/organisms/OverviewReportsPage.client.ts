/** Reports overview page: summary, charts, wealth and preview cards. */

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
import { setActiveCurrencyCookie } from '@/components/atoms/CurrencySwitcher.client';

const regions = {
  summary: { render: renderReportSummary },
  creeping: { render: renderReportRegion },
  charts: { render: renderReportCharts },
  previews: { render: renderReportRegion },
  wealth: { render: renderReportRegion },
};
const messages = {
  updated: 'overview data updated',
  loadError: 'Failed to load overview data. Please try again.',
};

function openCreepingCategory(event: MouseEvent): void {
  const row = (event.target as Element).closest<HTMLElement>('[data-creeping-category]');
  if (!row) return;
  row.focus({ preventScroll: true });
  document.dispatchEvent(
    new CustomEvent('open-category-drilldown', {
      detail: {
        categoryId: row.dataset.creepingCategory,
        categoryName: row.dataset.categoryName,
        templateId: row.dataset.templateId,
      },
    })
  );
}

function carryCurrencyToTransactions(event: MouseEvent, { state }: ReportPageController): void {
  if ((event.target as Element).closest('[data-creeping-transactions]')) {
    setActiveCurrencyCookie(state.currency);
  }
}

const overview = createReportPage({
  selector: '[data-report-page="overview"]',
  endpoint: '/api/reports',
  regions,
  clickHandlers: [openCategoryDrillDown, openCreepingCategory, carryCurrencyToTransactions],
  messages,
});

document.addEventListener('transactions-changed', () => {
  void overview.refresh('all', Object.keys(regions) as (keyof typeof regions)[], {
    announce: `Report: ${messages.updated}`,
    loadError: messages.loadError,
  });
});
