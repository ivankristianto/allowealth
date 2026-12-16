import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { parseArgs } from 'citty';
import { transactionsDeleteArgs } from '@/cli/commands/transactions';

const cli = fileURLToPath(new URL('../../src/cli/index.ts', import.meta.url));
let directory: string;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'aw-cli-'));
  const backups = [
    'sqlite-old.sql',
    'sqlite-latest.sql',
    'd1-newer.sql',
    'pre-restore-newer.dump',
    'sqlite-latest.db-wal',
    'sqlite-latest.db-shm',
    'sqlite-latest.db-journal',
    'sqlite-dump-wal',
    'sqlite-notes.txt',
    'sqlite-notes',
    'sqlite-notes.sql',
    'sqlite-notes.db',
  ];
  for (const [index, filename] of backups.entries()) {
    const path = join(directory, filename);
    const contents = filename.startsWith('sqlite-notes')
      ? 'Backup notes'
      : 'CREATE TABLE fixture (id INTEGER);';
    writeFileSync(path, contents);
    utimesSync(path, index + 1, index + 1);
  }
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

function runRestorePreview(args: string[]) {
  return execFileSync(
    process.execPath,
    ['--no-env-file', cli, ...args, '--backups-dir', directory, '--dry-run'],
    { cwd: directory, env: { AW_TARGET: 'd1', NO_COLOR: '1' }, encoding: 'utf8', stdio: 'pipe' }
  );
}

describe('SQLite restore CLI', () => {
  const restoreInvocations = [
    ['db', 'restore'],
    ['--target', 'sqlite', 'db', 'restore'],
    ['db', '-t', 'sqlite', 'restore'],
    ['db', 'restore', '--target=sqlite'],
    ['db', 'restore', '-tsqlite'],
  ];

  for (const args of restoreInvocations) {
    it(`selects the newest sqlite-* backup for aw ${args.join(' ')}`, () => {
      const output = runRestorePreview(args);

      expect(output).toContain(`- file: ${join(directory, 'sqlite-latest.sql')}`);
      expect(output).not.toContain('d1-newer.sql');
      expect(output).not.toContain('pre-restore-newer.dump');
      expect(output).not.toContain('sqlite-latest.db-wal');
      expect(output).not.toContain('sqlite-latest.db-shm');
      expect(output).not.toContain('sqlite-latest.db-journal');
      expect(output).not.toContain('sqlite-dump-wal');
      expect(output).not.toContain('sqlite-notes');
    });
  }

  it('refuses a retired target', () => {
    expect(() => runRestorePreview(['db', 'restore', '--target', 'd1'])).toThrow(
      'Invalid value for argument: --target (d1)'
    );
  });

  it('selects a SQLite backup from the cloud mirror', () => {
    const output = runRestorePreview([
      'db',
      'restore',
      '--source',
      'cloud',
      '--cloud-dir',
      directory,
    ]);

    expect(output).toContain(`- file: ${join(directory, 'sqlite-latest.sql')}`);
  });

  it('selects a newer extensionless SQL dump', () => {
    const file = join(directory, 'sqlite-dump');
    writeFileSync(
      file,
      '-- SQLite dump\nPRAGMA foreign_keys=OFF;\nBEGIN TRANSACTION;\nCREATE TABLE fixture (id INTEGER);\nCOMMIT;'
    );
    utimesSync(file, 3, 3);

    const output = runRestorePreview(['db', 'restore']);

    expect(output).toContain(`- file: ${file}\n`);
    expect(output).toContain('- format: sql');
  });

  it('selects a newer SQL dump with a legacy extension and quoted savepoint', () => {
    const file = join(directory, 'sqlite-legacy.dump');
    writeFileSync(
      file,
      'SAVEPOINT "dump;v2"; CREATE /* preserved comment */ TABLE fixture (id INTEGER); RELEASE "dump;v2";'
    );
    utimesSync(file, 3, 3);

    const output = runRestorePreview(['--target', 'sqlite', 'db', 'restore']);

    expect(output).toContain(`- file: ${file}\n`);
    expect(output).toContain('- format: sql');
  });

  it('ignores SQL inside comments and quotes cut off by the sample boundary', () => {
    const padding = ' '.repeat(4096);
    const commented = join(directory, 'sqlite-commented.sql');
    const quoted = join(directory, 'sqlite-quoted.sql');
    writeFileSync(
      commented,
      `SAVEPOINT "dump;v2" /* ; CREATE TABLE fixture (id INTEGER); ${padding} */; RELEASE "dump;v2";`
    );
    writeFileSync(quoted, `SAVEPOINT "dump; CREATE TABLE fixture (id INTEGER); ${padding}";`);
    utimesSync(commented, 3, 3);
    utimesSync(quoted, 4, 4);

    const output = runRestorePreview(['db', 'restore']);

    expect(output).toContain(`- file: ${join(directory, 'sqlite-latest.sql')}\n`);
    expect(output).not.toContain('sqlite-commented.sql');
    expect(output).not.toContain('sqlite-quoted.sql');
  });

  it('selects a SQLite database behind newer misnamed files', () => {
    const file = join(directory, 'sqlite-database.db');
    const database = new Database(file);
    try {
      database.run('CREATE TABLE fixture (id INTEGER);');
    } finally {
      database.close();
    }
    utimesSync(file, 3, 3);

    const output = runRestorePreview(['db', 'restore']);

    expect(output).toContain(`- file: ${file}\n`);
    expect(output).toContain('- format: sqlite-db');
  });

  it('requires --file when only other backup names are present', () => {
    rmSync(join(directory, 'sqlite-old.sql'));
    rmSync(join(directory, 'sqlite-latest.sql'));

    expect(() => runRestorePreview(['db', 'restore'])).toThrow('No SQLite backup found');

    const file = join(directory, 'pre-restore-newer.dump');
    const explicit = runRestorePreview(['db', 'restore', '--file', file]);
    expect(explicit).toContain(`- file: ${file}`);
  });
});

it('keeps the record ID when Citty parses a clustered SQLite flag', () => {
  const args = parseArgs(
    [
      '--id',
      'fixture-record',
      '--workspace-id',
      'fixture-workspace',
      '--user-id',
      'fixture-user',
      '-ytsqlite',
    ],
    transactionsDeleteArgs
  );

  expect(args.id).toBe('fixture-record');
  expect(args.yes).toBe(true);
});
