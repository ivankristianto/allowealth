import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');
const page = read('src/pages/transactions/index.astro');
const card = read('src/components/molecules/TransactionCard.astro');

// Island reloads replace everything inside a region, so anything that must outlive a
// reload (select mode, the row sheet and panel, gesture bindings) has to live outside it
describe('/transactions state that survives island reloads', () => {
  it('scopes select mode outside #transaction-list', () => {
    expect(page).toMatch(/data-bulk-scope\s+data-select-mode="false"/);
    expect(page.indexOf('data-bulk-scope')).toBeLessThan(page.indexOf('id="transaction-list"'));
  });

  it('renders the row sheet once in the layout and the row panel after the list island', () => {
    expect(card).not.toContain('<dialog');
    expect(read('src/layouts/ProtectedLayout.astro')).toContain('<TransactionRowSheet />');
    const host = page.slice(page.indexOf('data-row-panel-host'));
    expect(host.indexOf('<TransactionRowPanel />')).toBeGreaterThan(
      host.indexOf('</IslandRegion>')
    );
  });

  it('binds row gestures and edit history from the layout sheet, so rows fetched as HTML respond too', () => {
    const sheet = read('src/components/molecules/TransactionRowSheet.astro');
    expect(sheet).toContain('initTransactionRowTap();');
    expect(sheet).toContain('initTransactionSwipe();');
    expect(sheet).toContain('initTransactionHistory();');
  });

  // A member change reloads only the islands, so the month picker must already hold every member's months
  it('offers the months of every member', () => {
    expect(page).toMatch(
      /getAvailableMonths\(\s*user\.workspaceId,\s*\{\s*currency: selectedCurrency\s*\}/
    );
  });
});

describe('/transactions row hover actions', () => {
  const actions = card.match(/class="([^"]*)"\s+data-row-actions/)?.[1].split(/\s+/) ?? [];

  it('shows Edit and Delete on hover from @lg, never on touch or in select mode', () => {
    // Select mode hides them so a click on the row toggles it
    expect(
      actions.filter((token) => /(^|:)(hidden|flex|block|inline-flex|grid)!?$/.test(token))
    ).toEqual(['hidden', '@lg:pointer-fine:flex', 'in-data-[select-mode=true]:hidden!']);
  });

  it('floats them over the row from 39rem, clear of the amount, taking clicks only on buttons', () => {
    for (const token of [
      '@min-[39rem]:absolute',
      '@min-[39rem]:pointer-events-none',
      '@min-[39rem]:right-[calc(var(--amount-w)+var(--row-hint,0rem)+1.5rem)]',
      '@min-[52rem]:right-[calc(var(--amount-w)+var(--row-hint,0rem)+2rem)]',
    ]) {
      expect(actions).toContain(token);
    }
  });
});
