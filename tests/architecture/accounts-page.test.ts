import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const page = readFileSync('src/pages/accounts/index.astro', 'utf8');

describe('/accounts list', () => {
  // One row component at every width, like Transactions; no card and table pair toggled by CSS
  it('renders the list once, through AccountListPartial', () => {
    expect(page.match(/<AccountListPartial\b/g)).toHaveLength(1);
    expect(page).not.toMatch(/data-view="(card|table)"/);
  });
});

describe('/accounts/[id] ledger', () => {
  const detail = readFileSync('src/pages/accounts/[id].astro', 'utf8');

  // The account's rows are the Transactions list in ledger mode, not a hand-built list
  it('renders the ledger through TransactionListPartial for this account', () => {
    expect(detail).toMatch(/<TransactionListPartial\b[^/]*?ledgerAccountId=\{account\.id\}/);
    expect(detail).toContain('ledger_account_id: account.id');
  });
});
