import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

type Globals = Record<string, unknown>;

const GLOBAL_KEYS = ['window', 'document', 'DOMParser', 'HTMLElement'];

// Mirrors the responsive shape of TransactionSummaryPartial.astro: the strip below md,
// the card grid from md. The source checks at the bottom keep the two in step.
function summaryPartial(income: number, expenses: number): string {
  return `
    <dl id="summary-cards-container-mobile" class="grid md:hidden" data-summary-container>
      <div data-summary-card="income"><dd data-amount="${income}">${income}</dd></div>
      <div data-summary-card="expenses"><dd data-amount="${expenses}">${expenses}</dd></div>
    </dl>
    <div id="summary-cards-container" class="hidden md:grid" data-summary-container>
      <div data-summary-card="income">${income}</div>
      <div data-summary-card="expenses">${expenses}</div>
    </div>`;
}

describe('TransactionsRenderer summary refresh', () => {
  let saved: Globals;
  let win: Window;
  let renderer: typeof import('./TransactionsRenderer.client');

  beforeEach(async () => {
    saved = Object.fromEntries(GLOBAL_KEYS.map((key) => [key, (globalThis as Globals)[key]]));
    win = new Window({ url: 'http://localhost/transactions' });
    const globals = globalThis as Globals;
    globals.window = win;
    globals.document = win.document;
    globals.DOMParser = win.DOMParser;
    globals.HTMLElement = win.HTMLElement;

    win.document.body.innerHTML = `
      <div id="transaction-summary" data-summary-region>${summaryPartial(0, 500)}</div>
      <div id="summary-cards-skeleton" hidden></div>
      <div id="transaction-list-skeleton" class="hidden"></div>
      <div id="transaction-list"></div>`;

    renderer = await import('./TransactionsRenderer.client');
  });

  afterEach(() => {
    for (const key of GLOBAL_KEYS) (globalThis as Globals)[key] = saved[key];
    win.close();
  });

  function reloadSummary(income: number, expenses: number) {
    renderer.showLoadingState();
    renderer.renderSummaryCardsHtml(summaryPartial(income, expenses));
    renderer.hideLoadingState();
  }

  it('keeps the card grid hidden below md after a partial reload', () => {
    reloadSummary(100, 200);

    const grid = win.document.getElementById('summary-cards-container');
    const strip = win.document.getElementById('summary-cards-container-mobile');
    expect(grid?.classList.contains('hidden')).toBe(true);
    expect(grid?.classList.contains('md:grid')).toBe(true);
    expect(strip?.classList.contains('md:hidden')).toBe(true);
  });

  it('leaves exactly one strip and one grid, holding the new month', () => {
    reloadSummary(100, 200);
    reloadSummary(300, 400);

    const doc = win.document;
    expect(doc.querySelectorAll('#summary-cards-container-mobile')).toHaveLength(1);
    expect(doc.querySelectorAll('#summary-cards-container')).toHaveLength(1);
    expect(doc.querySelectorAll('[data-summary-container]')).toHaveLength(2);
    const amount = doc.querySelector('[data-summary-card="expenses"] [data-amount]');
    expect(amount?.getAttribute('data-amount')).toBe('400');
  });

  it('covers the whole summary with the skeleton while loading, at every width', () => {
    const region = win.document.getElementById('transaction-summary')!;
    const skeleton = win.document.getElementById('summary-cards-skeleton')!;

    renderer.showLoadingState();
    // The old summary keeps its place under the skeleton, so the list does not move
    expect(region.hasAttribute('inert')).toBe(true);
    expect(region.hasAttribute('hidden')).toBe(false);
    expect(region.getAttribute('aria-busy')).toBe('true');
    expect(skeleton.hasAttribute('hidden')).toBe(false);

    renderer.hideLoadingState();
    expect(region.hasAttribute('inert')).toBe(false);
    expect(region.hasAttribute('aria-busy')).toBe(false);
    expect(skeleton.hasAttribute('hidden')).toBe(true);
  });
});

describe('transaction summary markup contract', () => {
  const partial = readFileSync('src/components/partials/TransactionSummaryPartial.astro', 'utf8');
  const strip = readFileSync('src/components/molecules/TransactionSummaryStrip.astro', 'utf8');
  const cards = readFileSync('src/components/organisms/TransactionSummaryCards.astro', 'utf8');

  it('renders the phone strip and the md grid from the one partial', () => {
    expect(strip).toContain('id="summary-cards-container-mobile"');
    expect(strip).toContain('md:hidden');
    expect(partial).toContain('<TransactionSummaryStrip');
    expect(partial).toContain('id="summary-cards-container"');
    expect(partial).toContain('class="hidden md:grid');
  });

  it('wraps the partial in the region the client refreshes, with no copy of its markup', () => {
    expect(cards).toContain('id="transaction-summary"');
    expect(cards).toContain('data-summary-region');
    expect(cards).toContain('<TransactionSummaryPartial');
    expect(cards).not.toContain('<StatCard');
  });

  it('paints the list and pagination with the partials a reload swaps in', () => {
    const page = readFileSync('src/pages/transactions/index.astro', 'utf8');
    expect(page).toContain('<TransactionListPartial');
    expect(page).toContain('<PaginationPartial');
    expect(page).not.toContain('No matching transactions');
    expect(page).not.toContain('data-pagination-prev');
  });
});

describe('transactions partial reload request', () => {
  const page = readFileSync('src/components/organisms/TransactionsPage.client.ts', 'utf8');
  const request = page.slice(page.indexOf('await fetchTransactionsHtml('));
  const filterArg = request.slice(0, request.indexOf('},'));

  it('filters by the active currency, as the first paint does', () => {
    // The SSR page filters list, summary and day totals by currency; `_currency` only formats
    expect(filterArg).toContain('currency: state.currency');
  });
});
