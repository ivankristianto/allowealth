import { beforeAll, beforeEach, describe, expect, it, mock } from 'bun:test';
import { mockModuleForFile } from '@/lib/test-helpers/mock-module';
import * as realServices from '@/services';
import { parseRecurringOverviewParams } from './overview-params';

const TOTAL = 14;
const findAll = mock((_workspaceId: string, filters: { page: number; limit: number }) => {
  const start = (filters.page - 1) * filters.limit;
  const count = Math.max(0, Math.min(filters.limit, TOTAL - start));
  return Promise.resolve({
    templates: Array.from({ length: count }, (_, i) => ({ id: `t${start + i}` })),
    total: TOTAL,
    page: filters.page,
    limit: filters.limit,
  });
});

mockModuleForFile('@/services', realServices, () => ({
  recurringTemplateService: { findAll, hasTemplates: () => Promise.resolve(true) },
}));

let loadRecurringOverview: typeof import('./overview').loadRecurringOverview;

const load = (query: string) =>
  loadRecurringOverview(
    'ws-1',
    parseRecurringOverviewParams(new URLSearchParams(query), '2026-12'),
    ['templates']
  );

describe('loadRecurringOverview templates', () => {
  beforeAll(async () => {
    ({ loadRecurringOverview } = await import('./overview'));
  });

  beforeEach(() => findAll.mockClear());

  it('loads the requested page', async () => {
    const data = await load('page=2');
    expect(data.templates?.page).toBe(2);
    expect(data.templates?.templates).toHaveLength(4);
    expect(findAll).toHaveBeenCalledTimes(1);
  });

  // ?page=99 from an old URL, or the last template on the last page cancelled
  it('shows the last page for a page past the end', async () => {
    const data = await load('page=99');
    expect(data.templates?.page).toBe(2);
    expect(data.templates?.templates).toHaveLength(4);
    expect(findAll).toHaveBeenCalledTimes(2);
  });

  it('loads nothing else when only the templates are asked for', async () => {
    const data = await load('');
    expect(data.summary).toBeUndefined();
    expect(data.pending).toBeUndefined();
    expect(data.calendar).toBeUndefined();
  });
});
