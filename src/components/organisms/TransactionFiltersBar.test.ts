import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const source = readFileSync('src/components/organisms/TransactionFiltersBar.astro', 'utf8');

describe('TransactionFiltersBar', () => {
  it('uses semantic buttons and a hidden input for the type filter contract', () => {
    expect(source).toContain('<input type="hidden" name="type" value={typeFilter}');
    expect(source).toContain('data-filter-type="expense"');
    expect(source).toContain('data-filter-type="income"');
    expect(source).toContain("aria-pressed={typeFilter === 'expense'}");
    expect(source).toContain("aria-pressed={typeFilter === 'income'}");
    expect(source).not.toContain('<a data-filter-type=');
  });

  it('keeps progressive-enhancement URLs on the type buttons', () => {
    expect(source).toContain('const buildFilterUrl = (updates: Record<string, string>) => {');
    expect(source).toContain("data-filter-url={buildFilterUrl({ type: 'expense' })}");
    expect(source).toContain("data-filter-url={buildFilterUrl({ type: 'income' })}");
    expect(source).toContain("if (searchValue) params.set('search', searchValue);");
    expect(source).toContain(
      "if (categoryIds.length > 0) params.set('category_ids', categoryIds.join(','));"
    );
  });

  it('uses shared dropdown components for category and account filters', () => {
    expect(source).toContain(
      "import MultiSelectDropdown from '@/components/molecules/MultiSelectDropdown.astro'"
    );
    expect(source).toContain('inputName="category_ids"');
    expect(source).toContain('filterEventType="category_ids"');
    expect(source).toContain('inputName="account_ids"');
    expect(source).toContain('filterEventType="account_ids"');
  });

  it('keeps the search form semantics', () => {
    expect(source).toContain('role="search"');
    expect(source).toContain('aria-label="Filter transactions"');
    expect(source).toContain('data-filter-form');
  });

  it('holds one row: type, inline search from lg, and one Filters button with counts', () => {
    expect(source).not.toContain('data-reset-filters');
    expect(source).toMatch(/id="search-input"[\s\S]*?class="hidden min-w-0 flex-1 lg:block"/);
    expect(source).toContain('data-filter-count="sheet"');
    expect(source).toContain('data-filter-count="panel"');
    expect(source).toContain('hidden={panelFilterCount === 0}');
    expect(source).not.toMatch(/variant="popover"|<MultiSelectDropdown\s+id=/);
  });
});

describe('TransactionFiltersBar Filters dialog', () => {
  it('opens one native modal dialog at every width that closes on a backdrop tap', () => {
    expect(source).toMatch(
      /<dialog\s+id="transaction-filter-sheet"\s+class="modal modal-sheet lg:/
    );
    expect(source).not.toMatch(/modal-sheet lg:hidden/);
    expect(source).toContain('data-backdrop-close');
    expect(source).toContain('aria-controls="transaction-filter-sheet"');
    expect(source).toContain('<form method="dialog">');
  });

  it('renders each filter once, as the only instance of its group', () => {
    expect(source).toMatch(/variant="inline"\s+id="category"/);
    expect(source).toMatch(/variant="inline"\s+id="account"/);
    expect(source.match(/mirror=\{false\}/g)).toHaveLength(2);
  });

  it('picks a member with buttons the page handles, not links with stale filters', () => {
    expect(source).toContain('data-member-option={member.id}');
    expect(source).not.toContain('href={buildFilterUrl({ user_id');
  });

  it('clears filters without resetting type or month', () => {
    expect(source).toContain('data-clear-filters');
  });

  it('uses a text field for the sheet search, so Escape closes the sheet instead of clearing it', () => {
    expect(source).toMatch(/id="search-input-sheet"\s+type="text"\s+enterkeyhint="search"/);
  });
});
