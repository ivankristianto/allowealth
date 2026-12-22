import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const PAGE = 'src/pages/recurring/index';
const COVERAGE_PAGE = 'src/pages/recurring/forecast/index';
const OVERVIEW = 'src/pages/api/recurring/overview';

export async function compileRecurringOverview(buildDir: string) {
  // Use the compiler installed with Astro so the test uses the same version as the app.
  const requireFromAstro = createRequire(import.meta.resolve('astro'));
  const { transform } = requireFromAstro(
    '@astrojs/compiler-rs'
  ) as typeof import('@astrojs/compiler-rs');
  await Bun.build({
    entrypoints: [`${PAGE}.astro`, `${COVERAGE_PAGE}.astro`, `${OVERVIEW}.ts`],
    root: process.cwd(),
    outdir: buildDir,
    target: 'bun',
    external: ['astro', 'astro/*'],
    plugins: [
      {
        name: 'recurring-test-astro',
        setup(build) {
          build.onResolve({ filter: /^@\/services$/ }, () => ({
            path: resolve('src/services/index.ts'),
            external: true,
          }));
          build.onLoad({ filter: /\.astro$/ }, async ({ path }) => {
            // Skip the global authenticated shell and render the real recurring page in its slot.
            const source = path.endsWith('/ProtectedLayout.astro')
              ? '<slot name="header" /><slot name="header-actions" /><slot />'
              : await Bun.file(path).text();
            const compiled = transform(source, {
              filename: path,
              internalURL: 'astro/compiler-runtime',
              resultScopedSlot: true,
              resolvePath: (specifier) => specifier,
            });
            const error = compiled.diagnostics.find(({ severity }) => severity === 'error');
            if (error) throw new Error(`${path}: ${error.text}`);
            return { contents: compiled.code, loader: 'ts' };
          });
        },
      },
    ],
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
