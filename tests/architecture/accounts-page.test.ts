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
