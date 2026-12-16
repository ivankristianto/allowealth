import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';

const cli = fileURLToPath(new URL('./index.ts', import.meta.url));
let directory: string;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'aw-cli-'));
  const backups = ['sqlite-old.sql', 'sqlite-latest.sql', 'd1-newer.sql', 'pre-restore-newer.sql'];
  for (const [index, filename] of backups.entries()) {
    const path = join(directory, filename);
    writeFileSync(path, 'CREATE TABLE fixture (id INTEGER);');
    utimesSync(path, index + 1, index + 1);
  }
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

function runCli(args: string[]) {
  return spawnSync(
    process.execPath,
    ['--no-env-file', cli, ...args, '--backups-dir', directory, '--dry-run'],
    { cwd: directory, env: { AW_TARGET: 'd1' }, encoding: 'utf8' }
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
      const result = runCli(args);

      expect(result.stderr).toBe('');
      expect(result.status).toBe(0);
      expect(result.stdout).toContain(`- file: ${join(directory, 'sqlite-latest.sql')}`);
      expect(result.stdout).not.toContain('d1-newer.sql');
      expect(result.stdout).not.toContain('pre-restore-newer.sql');
    });
  }

  it('refuses a retired target', () => {
    const result = runCli(['db', 'restore', '--target', 'd1']);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Invalid target "d1"');
    expect(result.stdout).not.toContain('Restore preview:');
  });

  it('selects a SQLite backup from the cloud mirror', () => {
    const result = runCli(['db', 'restore', '--source', 'cloud', '--cloud-dir', directory]);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`- file: ${join(directory, 'sqlite-latest.sql')}`);
  });

  it('requires --file when only other backup names are present', () => {
    rmSync(join(directory, 'sqlite-old.sql'));
    rmSync(join(directory, 'sqlite-latest.sql'));

    const automatic = runCli(['db', 'restore']);
    expect(automatic.status).toBe(1);
    expect(automatic.stderr).toContain('No SQLite backup found');

    const file = join(directory, 'pre-restore-newer.sql');
    const explicit = runCli(['db', 'restore', '--file', file]);
    expect(explicit.status).toBe(0);
    expect(explicit.stdout).toContain(`- file: ${file}`);
  });
});
