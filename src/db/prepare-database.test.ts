import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Database } from 'bun:sqlite';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runSqliteMigrations } from './migrate';
import { backUpBeforeMigration, prepareDatabase, removeOldBackups } from './prepare-database';

let dir: string;
let dbPath: string;
let oldRelease: string;
let newRelease: string;

function writeRelease(name: string, migrations: string[]): string {
  const folder = join(dir, name);
  mkdirSync(join(folder, 'meta'), { recursive: true });
  const entries = migrations.map((sql, idx) => {
    writeFileSync(join(folder, `${idx}.sql`), sql);
    return { idx, version: '6', when: 1_000 + idx, tag: `${idx}`, breakpoints: true };
  });
  writeFileSync(join(folder, 'meta/_journal.json'), JSON.stringify({ entries }));
  return folder;
}

function backups(): string[] {
  return readdirSync(dir).filter((file) => file.includes('.pre-migration-'));
}

function rowCount(path: string, table = 'entries'): number {
  const database = new Database(path, { readonly: true });
  try {
    return database.query<{ n: number }, []>(`SELECT COUNT(*) AS n FROM ${table}`).get()!.n;
  } finally {
    database.close();
  }
}

function columns(path: string): string[] {
  const database = new Database(path, { readonly: true });
  try {
    return database
      .query<{ name: string }, []>('PRAGMA table_info(entries)')
      .all()
      .map(({ name }) => name);
  } finally {
    database.close();
  }
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'allowealth-prepare-'));
  dbPath = join(dir, 'app.db');
  const create = 'CREATE TABLE entries (id INTEGER PRIMARY KEY, body TEXT)';
  oldRelease = writeRelease('old', [create]);
  newRelease = writeRelease('new', [create, 'ALTER TABLE entries ADD note TEXT']);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('prepareDatabase', () => {
  it('creates a new database without a backup', () => {
    prepareDatabase(dbPath, newRelease);

    expect(columns(dbPath)).toContain('note');
    expect(backups()).toEqual([]);
  });

  it('keeps a private copy of the data as it was before the migration', () => {
    runSqliteMigrations(dbPath, oldRelease);
    const server = new Database(dbPath);
    server.run('PRAGMA journal_mode = WAL');
    server.run('PRAGMA wal_autocheckpoint = 0');
    server.run("INSERT INTO entries (body) VALUES ('only in the WAL')");

    prepareDatabase(dbPath, newRelease);
    server.close();

    const [backup, ...others] = backups();
    expect(others).toEqual([]);
    expect(rowCount(join(dir, backup))).toBe(1);
    expect(columns(join(dir, backup))).toEqual(['id', 'body']);
    expect(statSync(join(dir, backup)).mode & 0o777).toBe(0o600);
    expect(columns(dbPath)).toContain('note');
  });

  it('makes no backup when nothing is pending, also when the database is newer', () => {
    runSqliteMigrations(dbPath, newRelease);

    prepareDatabase(dbPath, newRelease);
    prepareDatabase(dbPath, oldRelease);

    expect(backups()).toEqual([]);
  });

  it('does not migrate a database that fails the integrity check', () => {
    runSqliteMigrations(dbPath, oldRelease);
    const database = new Database(dbPath);
    database.run('CREATE INDEX entries_body ON entries (body)');
    database.run("INSERT INTO entries (body) VALUES ('first-body')");
    database.close();
    const bytes = readFileSync(dbPath);
    bytes.write('wrong-body', bytes.lastIndexOf('first-body'));
    writeFileSync(dbPath, bytes);

    expect(() => prepareDatabase(dbPath, newRelease)).toThrow('Integrity check failed');

    expect(columns(dbPath)).toEqual(['id', 'body']);
    expect(backups()).toEqual([]);
  });

  it('clears an abandoned partial backup when nothing is pending', () => {
    const abandoned = `${dbPath}.pre-migration-20260101-000000.a.partial`;
    runSqliteMigrations(dbPath, newRelease);
    writeFileSync(abandoned, 'half');
    utimesSync(abandoned, 1, 1);

    prepareDatabase(dbPath, newRelease);

    expect(backups()).toEqual([]);
  });

  it('keeps no copy of a database that another container has just migrated', () => {
    const now = new Date('2026-01-01T00:00:00Z');
    runSqliteMigrations(dbPath, oldRelease);
    const first = backUpBeforeMigration(dbPath, newRelease, now)!;
    runSqliteMigrations(dbPath, newRelease);

    expect(backUpBeforeMigration(dbPath, newRelease, now)).toBeNull();

    expect(columns(first)).toEqual(['id', 'body']);
    expect(backups()).toHaveLength(1);
  });

  it('rolls back every pending migration when one of them fails', () => {
    const create = 'CREATE TABLE entries (id INTEGER PRIMARY KEY, body TEXT)';
    const broken = writeRelease('broken', [
      create,
      'ALTER TABLE entries ADD note TEXT',
      "INSERT INTO entries (body) VALUES ('x');--> statement-breakpoint\nINSERT INTO missing VALUES (1)",
    ]);
    runSqliteMigrations(dbPath, oldRelease);

    expect(() => prepareDatabase(dbPath, broken)).toThrow('missing');

    expect(columns(dbPath)).toEqual(['id', 'body']);
    expect(rowCount(dbPath)).toBe(0);
    expect(rowCount(dbPath, '__drizzle_migrations')).toBe(1);
  });

  it('clears a partial backup left by a stopped container', () => {
    runSqliteMigrations(dbPath, oldRelease);
    const abandoned = `${dbPath}.pre-migration-20260101-000000.a.partial`;
    const inProgress = `${dbPath}.pre-migration-20260101-000001.b.partial`;
    writeFileSync(abandoned, 'half');
    utimesSync(abandoned, 1, 1);
    writeFileSync(inProgress, 'half');

    prepareDatabase(dbPath, newRelease);

    expect(existsSync(abandoned)).toBe(false);
    expect(existsSync(inProgress)).toBe(true);
    expect(backups()).toHaveLength(2);
  });

  it('backs up and migrates while another process keeps writing', async () => {
    runSqliteMigrations(dbPath, oldRelease);
    const stopFile = join(dir, 'stop');
    const writer = Bun.spawn(
      [
        'bun',
        '-e',
        `const { Database } = require('bun:sqlite');
         const db = new Database(process.argv[1]);
         db.run('PRAGMA busy_timeout = 5000');
         db.run('PRAGMA journal_mode = WAL');
         let written = 0;
         while (!require('node:fs').existsSync(process.argv[2])) {
           db.run("INSERT INTO entries (body) VALUES (hex(randomblob(400)))");
           if (++written === 200) console.log('ready');
           Bun.sleepSync(2);
         }
         console.log(written);`,
        dbPath,
        stopFile,
      ],
      { stdout: 'pipe', stderr: 'pipe' }
    );
    const reader = writer.stdout.getReader();
    const decoder = new TextDecoder();
    let output = '';
    while (!output.includes('ready')) output += decoder.decode((await reader.read()).value);

    prepareDatabase(dbPath, newRelease);
    writeFileSync(stopFile, '');
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      output += decoder.decode(chunk.value);
    }

    expect(await writer.exited).toBe(0);
    expect(rowCount(dbPath)).toBe(Number(output.trim().split('\n').at(-1)));
    expect(rowCount(join(dir, backups()[0]))).toBeGreaterThanOrEqual(200);
  });
});

describe('starting while another process holds the database', () => {
  const HOLD_LOCK = `const { Database } = require('bun:sqlite');
    const db = new Database(process.argv[1]);
    db.run('BEGIN IMMEDIATE');
    console.log('locked');
    Bun.sleepSync(1500);
    db.run('COMMIT');`;
  const PREPARE = `const { prepareDatabase } = await import(process.argv[1]);
    prepareDatabase(process.argv[2], process.argv[3]);`;

  it('waits for the write lock and applies each migration once across two containers', async () => {
    const create = 'CREATE TABLE entries (id INTEGER PRIMARY KEY, body TEXT)';
    const addOne = writeRelease('add-one', [create, "INSERT INTO entries (body) VALUES ('once')"]);
    runSqliteMigrations(dbPath, oldRelease);
    const holder = Bun.spawn(['bun', '-e', HOLD_LOCK, dbPath], { stdout: 'pipe' });
    await holder.stdout.getReader().read();

    const containers = [1, 2].map(() =>
      Bun.spawn(
        ['bun', '-e', PREPARE, join(import.meta.dir, 'prepare-database.ts'), dbPath, addOne],
        {
          stdout: 'ignore',
          stderr: 'pipe',
        }
      )
    );

    expect(await Promise.all(containers.map((container) => container.exited))).toEqual([0, 0]);
    expect(rowCount(dbPath)).toBe(1);
    expect(rowCount(dbPath, '__drizzle_migrations')).toBe(2);
  });

  it('recovers a database that a crash left with a rollback journal', async () => {
    runSqliteMigrations(dbPath, oldRelease);
    const crash = Bun.spawn([
      'bun',
      '-e',
      `const db = new (require('bun:sqlite').Database)(process.argv[1]);
       db.run('PRAGMA cache_size = 1');
       db.run('BEGIN');
       for (let i = 0; i < 500; i++) db.run('INSERT INTO entries (body) VALUES (hex(randomblob(500)))');
       process.kill(process.pid, 'SIGKILL');`,
      dbPath,
    ]);
    await crash.exited;
    expect(existsSync(`${dbPath}-journal`)).toBe(true);

    prepareDatabase(dbPath, newRelease);

    expect(rowCount(dbPath)).toBe(0);
    expect(columns(dbPath)).toContain('note');
  });
});

describe('removeOldBackups', () => {
  function addBackup(day: number, suffixes = ['']): void {
    for (const suffix of suffixes) {
      const path = `${dbPath}${suffix}.pre-migration-2026010${day}-000000`;
      writeFileSync(path, `${day}`);
      utimesSync(path, day, day);
    }
  }

  it('keeps the five newest backups and the WAL files that belong to them', () => {
    for (const day of [1, 2, 3, 4, 5]) addBackup(day, ['', '-wal', '-shm']);
    for (const day of [6, 7]) addBackup(day);

    removeOldBackups(dbPath, `${dbPath}.pre-migration-20260107-000000`);

    const kept = [3, 4, 5].flatMap((day) =>
      ['', '-shm', '-wal'].map((suffix) => `app.db${suffix}.pre-migration-2026010${day}-000000`)
    );
    expect(backups().sort()).toEqual(
      [
        ...kept,
        'app.db.pre-migration-20260106-000000',
        'app.db.pre-migration-20260107-000000',
      ].sort()
    );
  });

  it('never removes the backup it just made, even when the others look newer', () => {
    for (const day of [2, 3, 4, 5, 6]) addBackup(day);
    addBackup(1);

    removeOldBackups(dbPath, `${dbPath}.pre-migration-20260101-000000`);

    expect(backups()).toHaveLength(5);
    expect(backups()).toContain('app.db.pre-migration-20260101-000000');
  });

  it('removes WAL files without a database and leaves other files alone', () => {
    addBackup(1, ['-wal', '-shm']);
    const manual = `${dbPath}.pre-v0.41.0-20261207`;
    const otherDatabase = join(dir, 'other.db.pre-migration-20260101-000000');
    writeFileSync(manual, 'manual');
    writeFileSync(otherDatabase, 'other');

    removeOldBackups(dbPath, `${dbPath}.pre-migration-20260102-000000`);

    expect(backups()).toEqual(['other.db.pre-migration-20260101-000000']);
    expect(readFileSync(manual, 'utf8')).toBe('manual');
    expect(existsSync(otherDatabase)).toBe(true);
  });
});
