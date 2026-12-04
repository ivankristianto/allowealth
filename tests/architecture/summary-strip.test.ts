import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');

// Each file renders a page's headline figures; the page and its `_render` route share it
const SUMMARY_SOURCES = [
  'src/components/partials/TransactionSummaryPartial.astro',
  'src/components/partials/OverviewSummaryCardsPartial.astro',
  'src/components/partials/IncomeSummaryCardsPartial.astro',
  'src/components/partials/RecurringStatsPartial.astro',
  'src/components/organisms/BudgetSummary.astro',
  'src/components/organisms/AccountPortfolioSummary.astro',
  'src/components/organisms/ForecastSummary.astro',
  'src/components/partials/ForecastTrajectorySummaryPartial.astro',
  'src/pages/reports/members/index.astro',
];

describe('page summaries', () => {
  it.each(SUMMARY_SOURCES)('%s renders its figures through SummaryStrip', (path) => {
    const source = read(path);
    expect(source).toContain('<SummaryStrip');
    expect(source).not.toContain('<StatCard');
    expect(source).not.toContain('KpiStrip');
  });

  it('keeps the phone strip and the md cards in one component', () => {
    const strip = read('src/components/molecules/SummaryStrip.astro');
    expect(strip).toContain('md:hidden');
    expect(strip).toContain('hidden gap-4 md:grid');
    expect(strip).toContain('<StatCard');
  });

  it('leaves Budget Allocations observing the summary root, outside the strip', () => {
    const budget = read('src/components/organisms/BudgetSummary.astro');
    // BudgetAllocations.client observes details.closest('section').parentElement
    expect(budget).toMatch(/<SummaryStrip[^>]*\/>\s*<section/);
  });
});
