import { expect, test } from 'bun:test';
import { Glob } from 'bun';
import { readFileSync } from 'node:fs';

const SHARED = 'src/components/partials/PaginationPartial.astro';
const OWN_CONTROL =
  /aria-label="(Pagination|(First|Previous|Next|Last) (drilldown )?page)"|data-pagination-step/;

test('paged lists render the shared control, with no copy of its markup', () => {
  const copies = Array.from(new Glob('src/**/*.astro').scanSync('.')).filter(
    (file) => file !== SHARED && OWN_CONTROL.test(readFileSync(file, 'utf8'))
  );
  expect(copies).toEqual([]);
  expect(readFileSync(SHARED, 'utf8')).toContain('data-pagination-step');
});
