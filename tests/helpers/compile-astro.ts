import { createRequire } from 'node:module';
import { basename, resolve } from 'node:path';

export async function compileAstro(
  buildDir: string,
  entrypoints: string[],
  stubs: Record<string, string> = {}
): Promise<void> {
  const requireFromAstro = createRequire(import.meta.resolve('astro'));
  const { transform } = requireFromAstro(
    '@astrojs/compiler-rs'
  ) as typeof import('@astrojs/compiler-rs');
  await Bun.build({
    entrypoints,
    root: process.cwd(),
    outdir: buildDir,
    target: 'bun',
    external: ['astro', 'astro/*'],
    plugins: [
      {
        name: 'astro-test-compiler',
        setup(build) {
          build.onResolve({ filter: /^@\/services$/ }, () => ({
            path: resolve('src/services/index.ts'),
            external: true,
          }));
          build.onResolve({ filter: /[?&]type=style/ }, ({ path }) => ({
            path,
            namespace: 'astro-style',
          }));
          build.onLoad({ filter: /.*/, namespace: 'astro-style' }, () => ({
            contents: '',
            loader: 'js',
          }));
          build.onLoad({ filter: /\.astro$/ }, async ({ path }) => {
            const source = stubs[basename(path)] ?? (await Bun.file(path).text());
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
}
