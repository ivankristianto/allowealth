import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { GUARDED_GLOBS, findLegacyTokens, isExcluded } from '@/cli/lib/design-tokens/legacy-scan';

// DESIGN.md lists the Allowealth token names; `bun run aw design-tokens migrate` fixes most hits
describe('design token names', () => {
  test('guarded sources use Allowealth token names, not the retired ones', () => {
    const root = process.cwd();
    const files = new Set(
      GUARDED_GLOBS.flatMap((pattern) => [...new Bun.Glob(pattern).scanSync({ cwd: root })])
    );
    expect(files.size).toBeGreaterThan(0);

    const hits = [...files]
      .filter((file) => !file.includes('node_modules/') && !isExcluded(file))
      .flatMap((file) =>
        findLegacyTokens(readFileSync(file, 'utf8')).map(
          (hit) => `${file}:${hit.line} ${hit.text} (${hit.label})`
        )
      );

    expect(hits).toEqual([]);
  });
});
