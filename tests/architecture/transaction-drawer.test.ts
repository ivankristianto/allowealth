import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const markup = readFileSync('src/components/organisms/TransactionDrawer.astro', 'utf8');
const client = readFileSync('src/components/organisms/TransactionDrawer.client.ts', 'utf8');

describe('TransactionDrawer', () => {
  it('styles the active tab with theme tokens so dark mode stays readable', () => {
    for (const source of [markup, client]) {
      expect(source).not.toContain('bg-white');
      expect(source).not.toContain("'text-primary'");
    }
    expect(client).toContain(
      "ACTIVE_TAB_CLASSES = ['bg-base-100', 'shadow-sm', 'text-base-content', 'font-bold']"
    );
  });

  it('keeps the inactive tab classes in the markup and the script in sync', () => {
    expect(client).toContain(
      "INACTIVE_TAB_CLASSES = ['bg-transparent', 'text-base-content/70', 'font-medium']"
    );
    expect(markup).toContain('bg-transparent text-base-content/70 font-medium');
  });

  it('gives both tabs a 44px touch target', () => {
    const tabClasses = markup.match(
      /id="drawer-tab-(expense|income)"\s+type="button"\s+class="([^"]+)"/g
    );
    expect(tabClasses).toHaveLength(2);
    for (const tab of tabClasses ?? []) {
      expect(tab).toContain('h-11');
      expect(tab).toContain('min-h-11');
    }
  });

  it('hides the Just Added section until the session has an entry', () => {
    expect(markup).toMatch(/class="[^"]*\bhidden\b[^"]*" data-recent-section/);
    expect(markup).not.toContain('empty-state-message');
    expect(client).toContain(
      "recentSection?.classList.toggle('hidden', isEditMode || sessionCount === 0)"
    );
  });
});
