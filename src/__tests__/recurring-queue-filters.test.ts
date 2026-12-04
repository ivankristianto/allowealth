import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const projectRoot = process.cwd();
const read = (path: string) => readFileSync(join(projectRoot, path), 'utf8');

describe('recurring queue filters', () => {
  it('renders queue pills as toggle buttons and tags queue items by type', () => {
    const list = read('src/components/organisms/RecurringPendingList.astro');
    const card = read('src/components/molecules/RecurringPendingCard.astro');

    expect(list).toContain('data-pending-filter="income"');
    expect(list).toContain('data-pending-filter="expense"');
    expect(list).toContain('data-occurrence-type={occurrence.templateType}');
    expect(card).toContain('data-occurrence-type={occurrence.templateType}');
  });

  // The route renders the queue already filtered, so a reload keeps the filter without a client pass
  it('renders the pending filter on reload and switches it without a request', () => {
    const client = read('src/components/organisms/RecurringPage.client.ts');
    const route = read('src/pages/api/recurring/overview.ts');
    const list = read('src/components/organisms/RecurringPendingList.astro');

    expect(route).toContain('typeFilter: params.pending');
    expect(list).toContain('hidden={isFilteredOut(occurrence.templateType)}');
    expect(client).toContain('function applyPendingQueueFilter()');
    expect(client).toContain('item.hidden = filteredOut;');
  });
});
