import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');

// A name that differs between page, client and route makes the group skip that region silently
const REPORT_PAGES = [
  {
    page: 'src/pages/reports/index.astro',
    client: 'src/components/organisms/OverviewReportsPage.client.ts',
    route: 'src/pages/api/reports/index.ts',
    endpoint: '/api/reports',
    regions: ['summary', 'charts', 'wealth', 'previews'],
  },
  {
    page: 'src/pages/reports/expenses/index.astro',
    client: 'src/components/organisms/ReportsPage.client.ts',
    route: 'src/pages/api/reports/expenses/index.ts',
    endpoint: '/api/reports/expenses',
    regions: ['summary', 'charts', 'table', 'members'],
  },
  {
    page: 'src/pages/reports/income/index.astro',
    client: 'src/components/organisms/IncomeReportsPage.client.ts',
    route: 'src/pages/api/reports/income/index.ts',
    endpoint: '/api/reports/income',
    regions: ['summary', 'sources', 'members', 'history'],
  },
];

const regionNames = (source: string) =>
  Array.from(source.matchAll(/<IslandRegion\s+name="([\w-]+)"/g), (match) => match[1]).sort();

describe('report island regions', () => {
  for (const { page, client, route, endpoint, regions } of REPORT_PAGES) {
    const pageSource = read(page);
    const clientSource = read(client);
    const routeSource = read(route);

    it(`${page} paints one region per partial, plus the selector`, () => {
      expect(regionNames(pageSource)).toEqual([...regions, 'selector'].sort());
      expect(pageSource).toMatch(
        /<IslandRegion name="selector" slot="header">\s+<ReportSelectorPartial/
      );
    });

    it(`${client} reloads the same regions from ${endpoint}`, () => {
      expect(clientSource).toContain(`endpoint: '${endpoint}'`);
      for (const name of regions) expect(clientSource).toMatch(new RegExp(`\\b${name}: \\{`));
      expect(pageSource).toContain(`data-api-endpoint="${endpoint}"`);
    });

    it(`${route} renders every region and the selector`, () => {
      for (const name of [...regions, 'selector']) {
        expect(routeSource).toMatch(new RegExp(`parts\\.${name} = `));
      }
      expect(routeSource).toContain('renderPartials(parts)');
    });
  }

  it('dims the content regions through inert, not inline styles', () => {
    for (const { page } of REPORT_PAGES) {
      const content = Array.from(
        read(page).matchAll(/<IslandRegion\s+name="(?!selector)[\w-]+"([^>]*)>/g),
        (match) => match[1]
      );
      expect(content.every((attrs) => attrs.includes('inert:opacity-50'))).toBe(true);
    }
    const renderer = read('src/components/organisms/ReportsRenderer.client.ts');
    expect(renderer).not.toMatch(/style\.(opacity|pointerEvents) = /);
  });
});
