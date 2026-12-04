import { describe, expect, it } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { Glob } from 'bun';

// Guards for docs/architecture/002-interactive-pages.md, "Island groups". Both allowlists list
// pages that have not moved onto src/lib/islands yet; delete an entry when its page moves.

const read = (path: string) => readFileSync(path, 'utf8');

/** API route that answers `_render=html` -> the page whose regions it refreshes. */
const ISLAND_HOSTS: Record<string, string> = {
  'src/pages/api/transactions/index.ts': 'src/pages/transactions/index.astro',
  'src/pages/api/reports/index.ts': 'src/pages/reports/index.astro',
  'src/pages/api/reports/expenses/index.ts': 'src/pages/reports/expenses/index.astro',
  'src/pages/api/reports/income/index.ts': 'src/pages/reports/income/index.astro',
  'src/pages/api/budget/overview.ts': 'src/pages/budget/index.astro',
  'src/pages/api/budget/history.ts': 'src/pages/budget/history.astro',
  'src/pages/api/recurring/index.ts': 'src/pages/recurring/index.astro',
  'src/pages/api/recurring/occurrences/index.ts': 'src/pages/recurring/index.astro',
  'src/pages/api/recurring/stats.ts': 'src/pages/recurring/index.astro',
  'src/pages/api/recurring/calendar.ts': 'src/pages/recurring/index.astro',
};

/** Partials a reload renders that the page's first paint does not (yet) render. */
const FIRST_PAINT_ALLOWLIST: Record<string, string[]> = {
  // BudgetActions.astro paints its own copy of the copy-budget button
  'src/pages/api/budget/overview.ts': ['src/components/partials/BudgetCopyActionPartial.astro'],
};

/** Client code that still parses partials or builds `_render` URLs itself. */
const CLIENT_ALLOWLIST = [
  'src/components/molecules/SecuritySessionsCard.astro',
  'src/components/organisms/CategoryDrillDownModal.astro',
  'src/components/molecules/AccountInlineHistory.client.ts',
  'src/components/molecules/SecurityAppPasswordsCard.client.ts',
  'src/components/molecules/TransactionHistory.client.ts',
  'src/components/organisms/CalculatorsPage.client.ts',
  'src/components/organisms/RecurringPage.client.ts',
  'src/components/organisms/ReportsRenderer.client.ts',
  'src/components/organisms/report-page.client.ts',
  'src/lib/api/budgetApiClient.ts',
  'src/lib/api/budgetHistoryApiClient.ts',
];

// The tsconfig path aliases that can point at a component
const ALIASES: Record<string, string> = {
  '@/': 'src/',
  '@components/': 'src/components/',
  '@layouts/': 'src/layouts/',
};

/** Server code that still writes `<!-- PARTIAL:name -->` by hand instead of renderPartials(). */
const MARKER_WRITER_ALLOWLIST = [
  'src/pages/api/account-categories/[id].ts',
  'src/pages/api/account-categories/index.ts',
  'src/components/partials/CalculatorResultsPartial.astro',
  'src/pages/api/budget/category-trends.ts',
  'src/pages/api/budget/history.ts',
  'src/pages/api/budget/overview.ts',
  'src/pages/api/reports/expenses/index.ts',
  'src/pages/api/reports/income/index.ts',
  'src/pages/api/reports/index.ts',
];

function resolveImport(from: string, specifier: string): string | null {
  for (const [alias, target] of Object.entries(ALIASES)) {
    if (specifier.startsWith(alias)) return normalize(target + specifier.slice(alias.length));
  }
  if (specifier.startsWith('.')) return normalize(join(dirname(from), specifier));
  return null;
}

function astroImports(file: string): string[] {
  return Array.from(read(file).matchAll(/from\s+['"]([^'"]+\.astro)['"]/g))
    .map((match) => resolveImport(file, match[1]))
    .filter((path): path is string => path !== null && existsSync(path));
}

/** Every .astro component a page renders, following imports through its components. */
function renderedComponents(page: string): Set<string> {
  const seen = new Set<string>();
  const queue = [page];
  while (queue.length > 0) {
    const file = queue.pop()!;
    for (const dep of astroImports(file)) {
      if (!seen.has(dep)) {
        seen.add(dep);
        queue.push(dep);
      }
    }
  }
  return seen;
}

/** The component a partial forwards its props to, when its template is that one tag and nothing else. */
function wrappedComponent(partial: string): string | null {
  const source = read(partial);
  const template = source.slice(source.indexOf('---', 3) + 3).trim();
  const tag = template.match(/^<([A-Z]\w*)\b[^<>]*\/>$/)?.[1];
  if (!tag) return null;
  const specifier = source.match(new RegExp(`import ${tag} from ['"]([^'"]+\\.astro)['"]`))?.[1];
  return specifier ? resolveImport(partial, specifier) : null;
}

function partialsRenderedBy(route: string): string[] {
  return astroImports(route).filter((path) => path.startsWith('src/components/partials/'));
}

describe('island groups', () => {
  it('paints every partial a reload renders with the same component on first load', () => {
    const missing: Record<string, string[]> = {};
    for (const [route, page] of Object.entries(ISLAND_HOSTS)) {
      const rendered = renderedComponents(page);
      const gaps = partialsRenderedBy(route).filter((partial) => {
        if (rendered.has(partial)) return false;
        const wrapped = wrappedComponent(partial);
        return !(wrapped && rendered.has(wrapped));
      });
      if (gaps.length > 0) missing[route] = gaps.sort();
    }
    expect(missing).toEqual(FIRST_PAINT_ALLOWLIST);
  });

  it('parses partials and builds _render URLs only in src/lib/islands', () => {
    const clientModules = [
      ...new Glob('src/**/*.client.ts').scanSync('.'),
      ...new Glob('src/lib/api/*ApiClient.ts').scanSync('.'),
    ].filter((file) => !file.startsWith('src/lib/islands/') && !file.endsWith('.test.ts'));
    const offendingModules = clientModules.filter((file) => /PARTIAL:|_render/.test(read(file)));

    // Inline <script> blocks in components fetch partials too
    const offendingScripts = [...new Glob('src/**/*.astro').scanSync('.')].filter((file) =>
      Array.from(read(file).matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)).some((block) =>
        /PARTIAL:|_render/.test(block[1])
      )
    );

    // Fails on a new offender, and on an allowlist entry that no longer offends
    expect([...offendingModules, ...offendingScripts].sort()).toEqual([...CLIENT_ALLOWLIST].sort());
  });

  it('writes partial markers only through src/lib/islands/partials.ts', () => {
    const files = [...new Glob('src/**/*.{ts,astro}').scanSync('.')].filter(
      (file) => !file.endsWith('.test.ts') && file !== 'src/lib/islands/partials.ts'
    );
    const writers = files
      .filter((file) => read(file).includes('<!-- PARTIAL:'))
      .filter((file) => !CLIENT_ALLOWLIST.includes(file))
      .sort();
    expect(writers).toEqual([...MARKER_WRITER_ALLOWLIST].sort());
  });
});
