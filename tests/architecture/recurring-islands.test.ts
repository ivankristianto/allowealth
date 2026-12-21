import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');

const regionNames = (source: string) =>
  Array.from(source.matchAll(/<IslandRegion\s+name="([\w-]+)"/g), (match) => match[1]).sort();

// A name that differs between page, client and route makes the group skip that region silently
describe('recurring island regions', () => {
  const page = read('src/pages/recurring/index.astro');
  const client = read('src/components/organisms/RecurringPage.client.ts');
  const route = read('src/pages/api/recurring/overview.ts');
  const regions = ['calendar', 'duplicates', 'pending', 'stats', 'templates', 'upcoming'];

  it('paints every region on the page and reloads them from the overview route', () => {
    expect(regionNames(page)).toEqual(regions);
    expect(client).toContain("endpoint: '/api/recurring/overview'");
    for (const name of regions) {
      expect(client).toMatch(new RegExp(`${name}: \\{\\}`));
      expect(route).toContain(`html.${name} = `);
    }
    expect(route).toContain('renderPartials(html)');
  });

  // The live region reads its whole content on every reload; the warning would repeat each time
  it('keeps the duplicate template warning outside the totals live region', () => {
    const live = page.slice(page.indexOf('aria-live="polite"'));
    const liveEnd = live.indexOf('</div>');
    expect(live.slice(0, liveEnd)).toContain('name="stats"');
    expect(live.slice(0, liveEnd)).not.toContain('name="duplicates"');
  });

  it('loads the first paint and the reload through one loader', () => {
    expect(page).toContain('loadRecurringOverview(');
    expect(route).toContain('loadRecurringOverview(');
  });

  // Inside the region, a reload replaced the search box mid-typing and dropped focus
  it('keeps the template filter bar outside the templates region', () => {
    const templatesRegion = page.slice(page.indexOf('name="templates"'));
    expect(page.indexOf('<RecurringTemplateFilterBar')).toBeLessThan(
      page.indexOf('name="templates"')
    );
    expect(templatesRegion.slice(0, templatesRegion.indexOf('</IslandRegion>'))).not.toContain(
      'RecurringTemplateFilterBar'
    );
    expect(read('src/components/organisms/RecurringTemplateList.astro')).not.toContain(
      'RecurringTemplateFilterBar'
    );
  });

  it('reads and writes every control through the shared URL state', () => {
    for (const source of [page, route, client]) {
      expect(source).toContain('parseRecurringOverviewParams(');
    }
    expect(client).toContain('writeRecurringOverviewParams(url.searchParams, state)');
  });

  it('switches view and the queue filter with the hidden attribute, not a class', () => {
    expect(client).not.toMatch(/classList\.(add|remove|toggle)\('hidden'/);
    expect(page).not.toMatch(/view !== '(list|calendar)' && 'hidden'/);
  });
});
