import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const page = readFileSync('src/pages/accounts/index.astro', 'utf8');

describe('/accounts table', () => {
  // pickTableCurrency is unit-tested; this keeps the page from going back to the workspace default
  it('allocates in the filtered currency through pickTableCurrency', () => {
    expect(page).toMatch(
      /<AccountTable[^>]*primaryCurrency=\{pickTableCurrency\(\s*filters\.currency,/
    );
  });
});
