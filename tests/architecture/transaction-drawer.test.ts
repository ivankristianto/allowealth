import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const markup = readFileSync('src/components/organisms/TransactionDrawer.astro', 'utf8');
const client = readFileSync('src/components/organisms/TransactionDrawer.client.ts', 'utf8');

function classList(name: string): string[] {
  const match = client.match(new RegExp(`${name} = \\[([^\\]]*)\\]`));
  return [...(match?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1] as string);
}

// The script swaps the tab classes it knows about; markup with other classes keeps them stuck
describe('TransactionDrawer type tabs', () => {
  it('renders the inactive tab with the classes the script removes on activate', () => {
    const inactive = classList('INACTIVE_TAB_CLASSES');

    expect(inactive.length).toBeGreaterThan(0);
    expect(markup).toContain(inactive.join(' '));
  });

  it('styles the tabs with theme tokens so dark mode stays readable', () => {
    expect(classList('ACTIVE_TAB_CLASSES')).not.toContain('bg-white');
    expect(markup).not.toContain('bg-white');
  });
});

const entryForm = readFileSync('src/components/molecules/TransactionEntryForm.astro', 'utf8');

describe('Transaction entry control labels', () => {
  it('associates labels with the visible form inputs', () => {
    for (const field of ['amount', 'title', 'date', 'account']) {
      const id = '{`${formId}-' + field + '`}';
      expect(entryForm).toContain('for=' + id);
      expect(entryForm).toContain('id=' + id);
    }
  });
});
