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
    expect(card).toContain('flex size-11 shrink-0 cursor-pointer');
  });

  it('keeps the phone list free of clipping ancestors, so day headers can stick', () => {
    expect(page).not.toMatch(/\smax-lg:overflow-hidden/);
    expect(page).toContain('sm:max-lg:overflow-hidden');
    expect(groups).toContain('max-sm:sticky max-sm:top-14');
  });

  it('renders the row sheet once, outside every list island', () => {
    expect(card).not.toContain('<dialog');
    expect(read('src/layouts/ProtectedLayout.astro')).toContain('<TransactionRowSheet />');
  });

  it('binds row gestures from the layout sheet, so rows fetched as HTML respond too', () => {
    const sheet = read('src/components/molecules/TransactionRowSheet.astro');
    expect(sheet).toContain('initTransactionRowTap();');
    expect(sheet).toContain('initTransactionSwipe();');
  });

  it('keeps the bulk action bar above the tab bar', () => {
    expect(bulkBar).toContain('fixed bottom-(--app-bottom-nav-h)');
    expect(globals).toContain(
      '--app-bottom-nav-h: calc(3.75rem + 1px + env(safe-area-inset-bottom))'
    );
  });

  it('moves import and export to the header menu and places its own period control', () => {
    expect(page).toContain('<TransactionPageActions slot="header-actions" />');
    expect(read('src/components/molecules/TransactionPageActions.astro')).toContain(
      'onPageReady(initTransactionActions)'
    );
    expect(page).toContain('headerSlotOnMobile={false}');
    expect(page).toMatch(/<PeriodNavigator\s+slot="period"[\s\S]*?dense\s*\/>/);
  });
});
