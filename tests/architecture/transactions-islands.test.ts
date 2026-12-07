import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');

describe('transactions island regions', () => {
  const partial = read('src/components/partials/TransactionSummaryPartial.astro');
  const strip = read('src/components/molecules/SummaryStrip.astro');
  const cards = read('src/components/organisms/TransactionSummaryCards.astro');
  const page = read('src/pages/transactions/index.astro');
  const client = read('src/components/organisms/TransactionsPage.client.ts');

  it('renders the phone strip and the md grid from one SummaryStrip', () => {
    expect(partial).toContain('<SummaryStrip');
    // Parity measures the md grid by this id; the phone strip takes the -mobile suffix
    expect(partial).toContain('id="summary-cards-container"');
    expect(strip).toContain('id={id ? `${id}-mobile` : undefined}');
    expect(strip).toMatch(/'@container grid [^']*md:hidden'/);
    expect(strip).toMatch(/'hidden gap-4 md:grid/);
  });

  it('wraps the summary partial in its region, with no copy of its markup', () => {
    expect(cards).toMatch(/<IslandRegion\s+name="summary"/);
    // The cards fade with a transition; a skeleton before the region would sit under them
    expect(cards).toMatch(/skeletonClass="absolute inset-0"\s+overlay/);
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
