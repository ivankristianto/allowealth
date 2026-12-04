import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');

describe('transactions island regions', () => {
  const partial = read('src/components/partials/TransactionSummaryPartial.astro');
  const strip = read('src/components/molecules/TransactionSummaryStrip.astro');
  const cards = read('src/components/organisms/TransactionSummaryCards.astro');
  const page = read('src/pages/transactions/index.astro');
  const client = read('src/components/organisms/TransactionsPage.client.ts');

  it('renders the phone strip and the md grid from the one partial', () => {
    expect(strip).toContain('id="summary-cards-container-mobile"');
    expect(strip).toContain('md:hidden');
    expect(partial).toContain('<TransactionSummaryStrip');
    expect(partial).toContain('id="summary-cards-container"');
    expect(partial).toContain('class="hidden md:grid');
  });

  it('wraps the summary partial in its region, with no copy of its markup', () => {
    expect(cards).toMatch(/<IslandRegion\s+name="summary"/);
    // The cards fade with a transition; a skeleton before the region would sit under them
    expect(cards).toMatch(/skeletonClass="absolute inset-0"\s+overlay/);
    expect(cards).toContain('<TransactionSummaryPartial');
    expect(cards).not.toContain('<StatCard');
  });

  it('paints the list and pagination with the partials a reload swaps in', () => {
    expect(page).toMatch(/<IslandRegion\s+name="list"\s+id="transaction-list"/);
    expect(page).toMatch(/<IslandRegion name="pagination">\s+<PaginationPartial/);
    expect(page).toContain('<TransactionListPartial');
    expect(page).not.toContain('No matching transactions');
    expect(page).not.toContain('data-pagination-prev');
  });

  it('reloads through one island group with a region per partial', () => {
    expect(client).toContain("endpoint: '/api/transactions'");
    for (const name of ['list', 'summary', 'pagination']) {
      expect(client).toMatch(new RegExp(`\\b${name}: \\{`));
    }
    expect(client).toContain('islands.abort()');
    // The first paint filters by the active currency; a reload must too
    expect(client).toContain('currency: () => transactionsDataStore.get().currency');
  });
});
