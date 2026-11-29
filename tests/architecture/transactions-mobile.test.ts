import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');
const page = read('src/pages/transactions/index.astro');
const card = read('src/components/molecules/TransactionCard.astro');
const groups = read('src/components/molecules/TransactionDateGroups.astro');
const bulkBar = read('src/components/organisms/BulkActionBar.astro');
const globals = read('src/styles/globals.css');

describe('/transactions below lg', () => {
  it('scopes select mode outside #transaction-list, so partial swaps keep it', () => {
    expect(page).toMatch(/data-bulk-scope\s+data-select-mode="false"/);
    expect(page.indexOf('data-bulk-scope')).toBeLessThan(page.indexOf('id="transaction-list"'));
  });

  it('hides bulk checkboxes until select mode is on', () => {
    expect(globals).toContain("[data-bulk-scope]:not([data-select-mode='true']) [data-bulk-only]");
    expect(groups).toMatch(/id="bulk-select-all-bar"\s+data-bulk-only/);
    expect(card.match(/data-bulk-only/g)?.length).toBe(2);
    expect(groups).toContain('data-select-mode-done');
  });

  it('gives the phone row checkbox a 44px target', () => {
    expect(card).toContain('-my-3 -ml-3 flex size-11 shrink-0 cursor-pointer');
  });

  it('keeps the bulk action bar above the tab bar', () => {
    expect(bulkBar).toContain('fixed bottom-(--app-bottom-nav-h)');
    expect(globals).toContain(
      '--app-bottom-nav-h: calc(3.75rem + 1px + env(safe-area-inset-bottom))'
    );
  });

  it('moves import, export and scan to the header menu and places its own period control', () => {
    expect(page).toContain('<TransactionPageActions slot="header-actions" />');
    expect(page).toContain('headerSlotOnMobile={false}');
    expect(page).toMatch(/<PeriodNavigator\s+slot="period"[\s\S]*?dense\s*\/>/);
  });
});
