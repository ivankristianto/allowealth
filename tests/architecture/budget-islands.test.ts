import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');

const regionNames = (source: string) =>
  Array.from(source.matchAll(/<IslandRegion\s+name="([\w-]+)"/g), (match) => match[1]).sort();

// A name that differs between page, client and route makes the group skip that region silently
describe('budget overview island regions', () => {
  const page = read('src/pages/budget/index.astro');
  const actions = read('src/components/molecules/BudgetActions.astro');
  const client = read('src/components/organisms/BudgetOverviewIslands.client.ts');
  const route = read('src/pages/api/budget/overview.ts');
  const contentRegions = ['advice', 'cards', 'summary', 'table'];

  it('paints the content regions on the page and the copy button in the toolbar', () => {
    expect(regionNames(page)).toEqual(contentRegions);
    expect(regionNames(actions)).toEqual(['copy-action']);
  });

  it('dims the content regions through inert', () => {
    const attrs = Array.from(
      page.matchAll(/<IslandRegion\s+name="[\w-]+"([^>]*)>/g),
      (match) => match[1]
    );
    expect(attrs.every((attr) => attr.includes('inert:opacity-50'))).toBe(true);
  });

  // The toolbar used to inline its own copy of the button, which drifted from the reload's
  it('renders the copy button from one component on first paint and on reload', () => {
    expect(actions).toMatch(
      /<IslandRegion name="copy-action" class="contents">\s+<BudgetCopyActionButton\b/
    );
    expect(actions.slice(0, actions.indexOf('<script>'))).not.toContain(
      'data-action-id="copy-budget"'
    );
    expect(read('src/components/partials/BudgetCopyActionPartial.astro')).toContain(
      '<BudgetCopyActionButton'
    );
  });

  it('reloads every region from the overview route', () => {
    expect(client).toContain("endpoint: '/api/budget/overview'");
    for (const name of [...contentRegions, 'copy-action']) {
      expect(client).toMatch(new RegExp(`'?${name}'?: \\{`));
      expect(route).toMatch(new RegExp(`parts(\\.${name}|\\['${name}'\\]) = `));
    }
    expect(route).toContain('parts.meta = ');
    expect(route).toContain('renderPartials(parts)');
  });
});
