import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');
const page = read('src/pages/transactions/index.astro');
const card = read('src/components/molecules/TransactionCard.astro');
const groups = read('src/components/molecules/TransactionDateGroups.astro');
const bulkBar = read('src/components/organisms/BulkActionBar.astro');
const globals = read('src/styles/globals.css');

describe('/transactions rows and select mode', () => {
  it('scopes select mode outside #transaction-list, so partial swaps keep it', () => {
    expect(page).toMatch(/data-bulk-scope\s+data-select-mode="false"/);
    expect(page.indexOf('data-bulk-scope')).toBeLessThan(page.indexOf('id="transaction-list"'));
  });

  it('shows select all only in select mode, at every width', () => {
    expect(globals).toContain("[data-bulk-scope]:not([data-select-mode='true']) [data-bulk-only]");
    expect(globals).not.toMatch(/@media \(width < 64rem\) \{\s*\[data-bulk-scope\]/);
    expect(groups).toMatch(/id="bulk-select-all-bar"\s+data-bulk-only/);
    expect(groups).toContain('data-select-mode-done');
    expect(read('src/components/molecules/TransactionPageActions.astro')).toMatch(
      /<li role="none">\s*<button[^>]*data-select-mode-toggle/
    );
  });

  it('turns the category circle into a 44px checkbox in select mode or under the pointer', () => {
    expect(card).not.toContain('data-bulk-only');
    expect(card).toMatch(
      /invisible absolute [^"]*size-11[^"]*in-data-\[select-mode=true\]:visible/
    );
    expect(card).toContain('pointer-fine:group-hover/row:visible');
  });

  it('keeps one row layout, with Edit and Delete on hover from @lg', () => {
    expect(card).not.toContain('@lg:hidden');
    expect(card).not.toContain('popovertarget');
    const actions = card.match(/class="([^"]*)"\s+data-row-actions/)?.[1].split(/\s+/) ?? [];
    expect(actions.slice(0, 6)).toEqual([
      'hidden',
      'shrink-0',
      'items-center',
      'gap-1',
      'pr-3',
      '@lg:pointer-fine:flex',
    ]);
    // Touch never shows them, and select mode hides them so a click on the row toggles it
    expect(
      actions.filter((token) => /(^|:)(hidden|flex|block|inline-flex|grid)!?$/.test(token))
    ).toEqual(['hidden', '@lg:pointer-fine:flex', 'in-data-[select-mode=true]:hidden!']);
    // From 39rem they float over the row, clear of the amount, and only their buttons take clicks
    for (const token of [
      '@min-[39rem]:absolute',
      '@min-[39rem]:pointer-events-none',
      '@min-[39rem]:right-[calc(var(--amount-w)+1.5rem)]',
      '@min-[52rem]:right-[calc(var(--amount-w)+2rem)]',
    ]) {
      expect(actions).toContain(token);
    }
  });

  it('gives the keyboard one stop per row: the checkbox and hover buttons stay out of Tab', () => {
    expect(card).not.toContain('group-focus-within/row');
    expect(card.match(/tabindex="-1"/g)?.length).toBe(5);
    expect(card).toMatch(/tabindex="-1"\s+data-bulk-select/);
    // The swipe and hover twins of Edit and Delete; rowActionAttributes gives each its label
    expect(card.match(/tabindex="-1"\s+\{\.\.\.editAttributes\}/g)?.length).toBe(2);
    expect(card.match(/tabindex="-1"\s+\{\.\.\.deleteAttributes\}/g)?.length).toBe(2);
  });

  it('labels the menu item by select mode and leaves select mode after a bulk delete', () => {
    const bulk = read('src/components/organisms/BulkActions.client.ts');
    expect(read('src/components/molecules/TransactionPageActions.astro')).toContain(
      '<span data-select-mode-label>Select transactions</span>'
    );
    expect(bulk).toContain("on ? 'Done selecting' : 'Select transactions'");
    expect(bulk).toContain(
      "payload.action === 'delete' && result.updated > 0) setSelectMode(false)"
    );
  });

  it('offers the months of every member, since a member change reloads only the islands', () => {
    expect(page).toContain(
      'transactionService.getAvailableMonths(user.workspaceId, { currency: selectedCurrency }, perf)'
    );
  });

  it('keeps the phone list free of clipping ancestors, so day headers can stick', () => {
    expect(page).not.toMatch(/\smax-lg:overflow-hidden/);
    expect(page).toContain('sm:max-lg:overflow-hidden');
    expect(groups).toContain('max-sm:sticky max-sm:top-14');
  });

  it('renders the row sheet once, outside every list island, with the edit history inside', () => {
    expect(card).not.toContain('<dialog');
    expect(card).not.toContain('data-history-container');
    expect(read('src/layouts/ProtectedLayout.astro')).toContain('<TransactionRowSheet />');
    const sheet = read('src/components/molecules/TransactionRowSheet.astro');
    expect(sheet).toContain('<TransactionRowDetails idPrefix={ROW_SHEET_ID} closeWith="dialog" />');
    expect(sheet).toContain('lg:not-open:[translate:100%_0]');
    expect(read('src/components/molecules/TransactionRowDetails.astro')).toContain(
      'data-history-container=""'
    );
  });

  it('docks the row details beside the list from lg, outside the list island', () => {
    const panel = read('src/components/molecules/TransactionRowPanel.astro');
    expect(panel).toContain('<aside');
    expect(panel).toContain('<TransactionRowDetails idPrefix={ROW_PANEL_ID} closeWith="panel" />');
    expect(panel).not.toContain('<dialog');
    const host = page.slice(page.indexOf('data-row-panel-host'));
    expect(host.indexOf('<TransactionRowPanel />')).toBeGreaterThan(
      host.indexOf('</IslandRegion>')
    );
    expect(page).toContain(
      'lg:has-[>[data-row-panel]:not([hidden])]:grid-cols-[minmax(0,1fr)_20rem]'
    );
  });

  it('binds row gestures from the layout sheet, so rows fetched as HTML respond too', () => {
    const sheet = read('src/components/molecules/TransactionRowSheet.astro');
    expect(sheet).toContain('initTransactionRowTap();');
    expect(sheet).toContain('initTransactionSwipe();');
    expect(sheet).toContain('initTransactionHistory();');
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
