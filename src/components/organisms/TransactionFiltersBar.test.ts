import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const source = readFileSync('src/components/organisms/TransactionFiltersBar.astro', 'utf8');

describe('TransactionFiltersBar', () => {
  it('marks the type filter buttons with aria-pressed', () => {
    for (const type of ['expense', 'income']) {
      expect(source).toMatch(new RegExp(`aria-pressed=\\{typeFilter === '${type}'\\}`));
    }
  });

  it('uses a text field for the sheet search, so Escape closes the sheet instead of clearing it', () => {
    expect(source).toMatch(/id="search-input-sheet"[^>]*type="text"/);
  });

  it('picks a member with buttons the page handles, not links with stale filters', () => {
    expect(source).toContain('data-member-option=');
    expect(source).not.toMatch(/href=\{buildFilterUrl\(\{\s*user_id/);
  });
});
