import { join } from 'node:path';
import { compileAstro } from './compile-astro';

const PAGE = 'src/pages/recurring/index';
const COVERAGE_PAGE = 'src/pages/recurring/forecast/index';
const OVERVIEW = 'src/pages/api/recurring/overview';

export async function compileRecurringOverview(buildDir: string) {
  await compileAstro(buildDir, [`${PAGE}.astro`, `${COVERAGE_PAGE}.astro`, `${OVERVIEW}.ts`], {
    'ProtectedLayout.astro': '<slot name="header" /><slot name="header-actions" /><slot />',
  });
  const { default: RecurringPage } = (await import(
    join(buildDir, `${PAGE}.js`)
  )) as typeof import('@/pages/recurring/index.astro');
  const { default: CoveragePage } = (await import(
    join(buildDir, `${COVERAGE_PAGE}.js`)
  )) as typeof import('@/pages/recurring/forecast/index.astro');
  const { GET } = (await import(
    join(buildDir, `${OVERVIEW}.js`)
  )) as typeof import('@/pages/api/recurring/overview');
  return { RecurringPage, CoveragePage, GET };
}
