import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');

describe('transactions island regions', () => {
  const partial = read('src/components/partials/TransactionSummaryPartial.astro');
  const cards = read('src/components/organisms/TransactionSummaryCards.astro');
  const page = read('src/pages/transactions/index.astro');
  const client = read('src/components/organisms/TransactionsPage.client.ts');

  // The parity tool measures the md grid by this id
  it('keeps the summary id the parity tool measures', () => {
    expect(partial).toContain('id="summary-cards-container"');
  });

  it('wraps the summary partial in its region, with no copy of its markup', () => {
    expect(cards).toMatch(/<IslandRegion\s+name="summary"/);
    expect(cards).toContain('<TransactionSummaryPartial');
    expect(cards).not.toContain('<StatCard');
    expect(cards).not.toContain('<SummaryStrip ');
    expect(cards).toContain('<SummaryStripSkeleton count={3}');
  });

  it('paints the list and pagination with the partials a reload swaps in', () => {
    expect(page).toMatch(/<IslandRegion\s+name="list"\s+id="transaction-list"/);
    expect(page).toMatch(/<IslandRegion name="pagination">\s+<PaginationPartial/);
    expect(page).toContain('<TransactionListPartial');
    expect(page).not.toContain('No matching transactions');
    expect(page).not.toContain('data-pagination-prev');
  });

  it('paints the filter chips with the partial a reload swaps in, named on the server', () => {
    expect(page).toMatch(/<IslandRegion name="chips"[^>]*>\s+<TransactionFilterChipsPartial/);
    const api = read('src/pages/api/transactions/index.ts');
    expect(api).toContain('TransactionFilterChipsPartial');
    expect(api).toContain('parts.chips =');
    expect(read('src/components/partials/TransactionFilterChipsPartial.astro')).toContain(
      'data-remove-filter={chip.param}'
    );
  });

  it('reloads through one island group with a region per partial', () => {
    expect(client).toContain("endpoint: '/api/transactions'");
    for (const name of ['list', 'summary', 'chips', 'pagination']) {
      expect(client).toMatch(new RegExp(`\\b${name}: \\{`));
    }
    expect(client).toContain('islands.abort()');
    // The first paint filters by the active currency; a reload must too
    expect(client).toContain('currency: () => transactionsDataStore.get().currency');
  });
});
