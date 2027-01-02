import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AstroIntegration } from 'astro';

const READER_PAGE = 'offline/index.html';
const READER_URL = '/offline/';
const UNHASHED_FILES = ['scripts/theme-init.js', 'favicon.svg'];
const WORKER_FILE = 'app-lock-worker.js';
const LIST_FILE = 'offline-copy-files.json';
const NO_BUILD = "const OFFLINE_BUILD = 'none';";
const VERSION_LENGTH = 16;

export function collectReaderFiles(clientDir: string): string[] {
  const assets = readdirSync(join(clientDir, '_astro')).map((name) => `_astro/${name}`);
  const reached = new Set([READER_PAGE, ...UNHASHED_FILES]);
  for (const file of reached) {
    const text = readFileSync(join(clientDir, file), 'utf8');
    for (const asset of assets) {
      if (text.includes(asset.slice('_astro/'.length))) reached.add(asset);
    }
  }
  return [...reached].sort();
}

export function offlineFileLists(clientDir: string) {
  const shell = collectReaderFiles(clientDir);
  const assets = readdirSync(join(clientDir, '_astro')).map((name) => `_astro/${name}`);
  const files = [...new Set([...shell, ...assets])].sort();
  const hash = createHash('sha256');
  for (const file of files) hash.update(file).update(readFileSync(join(clientDir, file)));
  const urls = (names: string[]) =>
    names.map((name) => (name === READER_PAGE ? READER_URL : `/${name}`));
  return {
    version: hash.digest('hex').slice(0, VERSION_LENGTH),
    shell: urls(shell),
    files: urls(files),
  };
}

export function nameBuildInWorker(worker: string, version: string): string {
  if (!worker.includes(NO_BUILD)) throw new Error('The worker has no build name to fill');
  return worker.replace(NO_BUILD, `const OFFLINE_BUILD = '${version}';`);
}

export function offlineReaderFiles(): AstroIntegration {
  return {
    name: 'offline-reader-files',
    hooks: {
      'astro:build:done': ({ dir }) => {
        const clientDir = fileURLToPath(dir);
        const workerPath = join(clientDir, WORKER_FILE);
        const lists = offlineFileLists(clientDir);
        writeFileSync(join(clientDir, LIST_FILE), JSON.stringify(lists));
        writeFileSync(
          workerPath,
          nameBuildInWorker(readFileSync(workerPath, 'utf8'), lists.version)
        );
      },
    },
  };
}
