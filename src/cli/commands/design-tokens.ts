/* eslint-disable no-console -- CLI output is intentional */
import { defineCommand } from 'citty';

const pathsArg = {
  type: 'positional',
  description: 'Globs relative to the repo root (default: every folder the guard covers)',
  required: false,
} as const;

async function listFiles(globs: string[]): Promise<string[]> {
  const { isExcluded } = await import('../lib/design-tokens/legacy-scan');
  const files = new Set<string>();
  for (const pattern of globs) {
    for (const file of new Bun.Glob(pattern).scanSync({ cwd: process.cwd(), dot: true })) {
      if (!file.includes('node_modules/') && !isExcluded(file)) files.add(file);
    }
  }
  return [...files].sort();
}

async function resolveGlobs(positional: string[]): Promise<string[]> {
  if (positional.length > 0) return positional;
  const { GUARDED_GLOBS } = await import('../lib/design-tokens/legacy-scan');
  return GUARDED_GLOBS;
}

export default defineCommand({
  meta: {
    name: 'design-tokens',
    description: 'Rename DaisyUI-era classes and variables to the Allowealth token names',
  },
  subCommands: {
    migrate: defineCommand({
      meta: {
        name: 'migrate',
        description: 'Rewrite legacy token names in place (safe to run again)',
      },
      args: {
        paths: pathsArg,
        check: {
          type: 'boolean',
          description: 'Report what would change and exit 1 if anything would; write nothing',
          default: false,
        },
        verbose: { type: 'boolean', description: 'Print every renamed token', default: false },
      },
      async run({ args }) {
        const { rewriteSource } = await import('../lib/design-tokens/rewrite');
        const files = await listFiles(await resolveGlobs(args._ as string[]));
        let total = 0;
        let touched = 0;

        for (const file of files) {
          const source = await Bun.file(file).text();
          const { text, changes } = rewriteSource(source);
          if (changes.length === 0) continue;
          touched++;
          total += changes.length;
          console.log(`${file}: ${changes.length}`);
          if (args.verbose) {
            for (const change of changes)
              console.log(`  ${change.line}: ${change.from} -> ${change.to}`);
          }
          if (!args.check) await Bun.write(file, text);
        }

        const verb = args.check ? 'would rename' : 'renamed';
        console.log(`\n${verb} ${total} tokens in ${touched} of ${files.length} files`);
        if (args.check && total > 0) process.exitCode = 1;
      },
    }),
    audit: defineCommand({
      meta: {
        name: 'audit',
        description: 'Count legacy token names, including DaisyUI names the codemod cannot map',
      },
      args: {
        paths: pathsArg,
        files: {
          type: 'boolean',
          description: 'List each hit with its file and line',
          default: false,
        },
      },
      async run({ args }) {
        const { findLegacyTokens } = await import('../lib/design-tokens/legacy-scan');
        const files = await listFiles(await resolveGlobs(args._ as string[]));
        const counts = new Map<string, number>();
        let total = 0;

        for (const file of files) {
          for (const hit of findLegacyTokens(await Bun.file(file).text())) {
            total++;
            const key = `${hit.text}  (${hit.label})`;
            counts.set(key, (counts.get(key) ?? 0) + 1);
            if (args.files) console.log(`${file}:${hit.line}  ${hit.text}  ${hit.label}`);
          }
        }

        for (const [key, count] of [...counts].sort((a, b) => b[1] - a[1])) {
          console.log(`${String(count).padStart(6)}  ${key}`);
        }
        console.log(`\n${total} legacy tokens in ${files.length} files`);
        if (total > 0) process.exitCode = 1;
      },
    }),
  },
});
