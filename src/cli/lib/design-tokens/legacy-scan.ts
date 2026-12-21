import { BTN_CLASS, BTN_SELECTOR, rewriteSource } from './rewrite';

/** Everywhere token names live: the guard fails on a legacy name here and `migrate` defaults to it. */
export const GUARDED_GLOBS = [
  'src/**/*.{astro,ts,tsx,js,mjs,css,md,html,json}',
  'tests/**/*.ts',
  'e2e/**/*.ts',
  'apps/site/src/**/*.{astro,ts,js,css,md}',
  'apps/site/*.{md,json}',
  'design-system/**/*.{md,json}',
  '.claude/rules/**/*.md',
  '.claude/CLAUDE.md',
  '.claude/memory/MEMORY.md',
];

/**
 * Files that must keep the old names: the rename table and its tests, and the stored
 * category colour keys (database schema, seed data and the module that maps them).
 */
const EXCLUDED = new RegExp(
  [
    '^src/cli/lib/design-tokens/',
    '^src/cli/commands/design-tokens',
    '^src/lib/category-colors(\\.test)?\\.ts$',
    '^src/db/schema/',
    '^src/db/seed/',
  ].join('|')
);

export function isExcluded(path: string): boolean {
  return EXCLUDED.test(path);
}

/** DaisyUI names with no mapping, or that only DaisyUI defines. */
const LEGACY_PATTERNS: ReadonlyArray<readonly [label: string, pattern: RegExp]> = [
  ['base-* colour', /\bbase-(?:100|200|300|content)\b/g],
  [
    '*-content colour pair',
    /\b(?:primary|secondary|accent|neutral|info|success|warning|error)-content\b/g,
  ],
  ['interpolated *-content colour', /\}-content\b/g],
  // A colour variable built from a stored category key skips the rename; map the key first
  ['interpolated colour variable', /--color-\$\{/g],
  [
    'DaisyUI colour variant',
    /\b(?:badge|alert|input|select|textarea|link|button)-(?:error|neutral|secondary)\b/g,
  ],
  ['btn class', /(?<![\w$-])\.?btn-[\w${}-]+/g],
  ['btn selector', BTN_SELECTOR],
  ['btn class', BTN_CLASS],
  [
    'DaisyUI component part',
    /\b(?:card-body|card-title|card-actions|modal-box|modal-action|table-zebra|link-hover|alert-soft)\b/g,
  ],
  [
    'DaisyUI theme variable',
    /--(?:radius-(?:selector|field|box)|size-(?:selector|field)|depth|noise)\b/g,
  ],
  ['DaisyUI package', /\bdaisy\s?ui\b/gi],
];

export interface LegacyHit {
  line: number;
  label: string;
  text: string;
}

function lineAt(text: string, index: number): number {
  return text.slice(0, index).split('\n').length;
}

const bare = (text: string) => text.replace(/^\./, '');

/** Every legacy token in `source`: names the codemod would rename plus DaisyUI-only names. */
export function findLegacyTokens(source: string): LegacyHit[] {
  const renames: LegacyHit[] = rewriteSource(source).changes.map((change) => ({
    line: change.line,
    label: `rename to ${change.to}`,
    text: change.from,
  }));

  const patternHits: LegacyHit[] = [];
  for (const [label, pattern] of LEGACY_PATTERNS) {
    for (const match of source.matchAll(new RegExp(pattern.source, pattern.flags))) {
      const hit = { line: lineAt(source, match.index ?? 0), label, text: match[0] };
      // A pattern hit inside a token the codemod already renames is the same finding
      const covered = renames.some(
        (rename) => rename.line === hit.line && rename.text.includes(bare(hit.text))
      );
      if (!covered) patternHits.push(hit);
    }
  }

  const seen = new Set<string>();
  return [...renames, ...patternHits]
    .filter((hit) => {
      const key = `${hit.line}:${bare(hit.text)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.line - b.line);
}
