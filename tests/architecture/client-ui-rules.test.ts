/**
 * UI rules that used to be checked one component at a time by grepping its source.
 * Each rule now runs over every component, so a new component can't skip it.
 */
import { describe, expect, it } from 'bun:test';
import { Glob } from 'bun';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dir, '..', '..');

function sources(pattern: string): Array<[file: string, source: string]> {
  return Array.from(new Glob(pattern).scanSync({ cwd: ROOT }))
    .filter((file) => !file.includes('.test.'))
    .sort()
    .map((file) => [file, readFileSync(join(ROOT, file), 'utf8')]);
}

function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$|<!--[\s\S]*?-->/gm, '');
}

describe('client UI rules', () => {
  // Feedback goes through toasts and <dialog> modals (CLAUDE.md, ADR quick reference)
  it('never opens a browser alert, confirm or prompt', () => {
    const offenders = sources('src/**/*.{astro,client.ts}')
      .filter(([, source]) =>
        /(?<![\w.])(?:window\.)?(alert|confirm|prompt)\(/.test(withoutComments(source))
      )
      .map(([file]) => file);

    expect(offenders).toEqual([]);
  });

  // A canvas chart is invisible to screen readers, so its numbers need a table too
  it('gives every chart canvas a screen-reader data table', () => {
    const offenders = sources('src/**/*.astro')
      .filter(([, source]) => source.includes('<canvas'))
      .filter(([, source]) => !/<table class="sr-only"[^>]*aria-label="[^"]+"/.test(source))
      .map(([file]) => file);

    expect(offenders).toEqual([]);
  });

  // Pages load data through services; a fetch back to our own origin with the user's
  // cookie forwards credentials to whatever host the request claimed to be
  it('never fetches its own origin with the request cookie from a page', () => {
    const offenders = sources('src/{pages,components}/**/*.astro')
      .filter(
        ([, source]) =>
          source.includes('Astro.url.origin') ||
          source.includes("Astro.request.headers.get('cookie')")
      )
      .map(([file]) => file);

    expect(offenders).toEqual([]);
  });
});
