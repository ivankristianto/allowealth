/**
 * Client scripts find their elements by data-* attributes (ADR 002). A renamed or removed
 * attribute leaves the selector matching nothing, and the feature dies without an error.
 * This replaces per-component tests that grepped each .astro file for its own hooks.
 */
import { describe, expect, it } from 'bun:test';
import { Glob } from 'bun';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dir, '..', '..');

// Selectors with no markup left. Remove an entry once its selector is fixed or gone.
const KNOWN_STALE = new Set([
  // The row buttons moved into the row panel in #535 and #537; TransactionsPage.client.ts
  // still delegates clicks for them. Follow-up: drop that dead branch.
  'edit-transaction',
  'duplicate-transaction',
  'delete-transaction',
  // CategoryModal's colour preview syncs a swatch and label its markup no longer renders.
  'color-swatch',
  'color-name-label',
  // An optional override in Header.client.ts that no markup sets; the text content is used.
  'period-label',
]);

function read(file: string): string {
  return readFileSync(join(ROOT, file), 'utf8');
}

function scan(pattern: string): string[] {
  return Array.from(new Glob(pattern).scanSync({ cwd: ROOT })).filter(
    (file) => !file.includes('.test.')
  );
}

function kebabCase(name: string): string {
  return name.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`);
}

function camelCase(name: string): string {
  return name.replace(/-([a-z0-9])/g, (_, char: string) => char.toUpperCase());
}

// The scripts a page ships: .client.ts modules and the <script> blocks inside .astro files
function clientCode(file: string): string {
  const source = read(file);
  if (!file.endsWith('.astro')) return source;
  return [...source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
    .map((match) => match[1])
    .join('\n');
}

function queriedHooks(): Map<string, Set<string>> {
  const hooks = new Map<string, Set<string>>();
  for (const file of [...scan('src/**/*.client.ts'), ...scan('src/**/*.astro')]) {
    const code = clientCode(file);
    const selectors = [...code.matchAll(/\[data-([a-z0-9-]+)/g)].map((match) => match[1] as string);
    // Chart.js tooltip callbacks get `context.dataset`, which is chart data, not a DOM node
    const reads = [
      ...code.matchAll(/(?<!context\.)dataset\.([A-Za-z0-9]+)(?![A-Za-z0-9]|\s*=[^=])/g),
    ].map((match) => kebabCase(match[1] as string));
    for (const name of [...selectors, ...reads]) {
      const files = hooks.get(name) ?? new Set<string>();
      files.add(file);
      hooks.set(name, files);
    }
  }
  return hooks;
}

describe('client script data-* hooks', () => {
  const hooks = queriedHooks();
  // Selectors, attribute reads and comments don't count as markup, or every hook would find itself
  const markup = scan('src/**/*.{astro,ts}')
    .map(read)
    .join('\n')
    .replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$|<!--[\s\S]*?-->/gm, '')
    .replace(/\[data-[a-z0-9-]+/g, '')
    .replace(/(get|has|remove)Attribute\(\s*['"`]data-[a-z0-9-]+/g, '')
    .replace(/dataset\.[A-Za-z0-9]+(?![A-Za-z0-9]|\s*=[^=])/g, '');

  function rendered(name: string): boolean {
    return (
      new RegExp(`data-${name}(?![a-z0-9-])`).test(markup) ||
      new RegExp(`dataset\\.${camelCase(name)}\\s*=[^=]`).test(markup)
    );
  }

  it('finds the hooks it checks', () => {
    expect(hooks.size).toBeGreaterThan(200);
  });

  it('point at attributes some component or script still renders', () => {
    const missing = [...hooks]
      .filter(([name]) => !KNOWN_STALE.has(name) && !rendered(name))
      .map(([name, files]) => `data-${name} (queried in ${[...files].join(', ')})`);

    expect(missing).toEqual([]);
  });

  it('lists no stale selector that has since been fixed', () => {
    expect([...KNOWN_STALE].filter((name) => !hooks.has(name) || rendered(name))).toEqual([]);
  });
});
