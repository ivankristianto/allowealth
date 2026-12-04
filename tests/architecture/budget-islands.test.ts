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

describe('budget history island region', () => {
  const page = read('src/pages/budget/history.astro');
  const client = read('src/components/organisms/BudgetHistoryPage.client.ts');

  it('paints one table region that both history routes reload', () => {
    expect(regionNames(page)).toEqual(['table']);
    expect(client).toContain("endpoint: '/api/budget/history'");
    expect(client).toContain("'/api/budget/category-trends'");
    for (const route of ['history', 'category-trends']) {
      expect(read(`src/pages/api/budget/${route}.ts`)).toMatch(
        /renderPartials\(\{ table: \w+ \}\)/
      );
    }
  });

  // A reload of ?view=trends used to paint the monthly table, then fetch the trends over it
  it('paints the trends view for ?view=trends and keeps the range in the URL', () => {
    expect(page).toMatch(/trendsData \? \(\s+<BudgetCategoryTrendsPartial/);
    expect(page).toContain("url.searchParams.get('months')");
    expect(client).toContain("url.searchParams.set('months'");
    expect(client).toContain('monthRange.listen(');
    expect(client).not.toContain('monthRange.subscribe(');
  });

  it('shows the footnote spinner from the region aria-busy, with no class toggles', () => {
    const busy = 'group-has-[#budget-history-table-body[aria-busy]]/history:';
    expect(page).toContain('group/history');
    expect(page).toContain(`${busy}inline`);
    expect(page).toContain(`${busy}hidden`);
    const renderer = read('src/components/organisms/BudgetHistoryRenderer.client.ts');
    expect(renderer).not.toMatch(/classList\.(add|remove|toggle)\('hidden'/);
  });
});

describe('budget history rows after a reload', () => {
  // ProgressBar sets bar widths only for rows it hears about, so a reload left the bars at 0%
  it('tells ProgressBar and ScrollHint about the new rows', () => {
    const renderer = read('src/components/organisms/BudgetHistoryRenderer.client.ts');
    expect(renderer).toContain("new CustomEvent('budget-content-updated')");
    expect(read('src/components/atoms/ProgressBar.client.ts')).toContain(
      "addEventListener('budget-content-updated'"
    );
  });

  // Astro loads a component's script only when the page renders it, and ?view=trends paints no bars
  it('loads the ProgressBar script even when the first paint is the trends view', () => {
    expect(read('src/components/organisms/BudgetHistoryPage.client.ts')).toContain(
      "import '@/components/atoms/ProgressBar.client';"
    );
  });
});
