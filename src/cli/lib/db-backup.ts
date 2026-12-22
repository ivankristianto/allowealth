import { Database } from 'bun:sqlite';
import {
  chmodSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { dirname, extname, resolve } from 'node:path';

export type RestoreFormat = 'sqlite-db' | 'sql';

export interface SqliteBackup {
  path: string;
  name: string;
  mtime: number;
  size: number;
}

export const SQLITE_BACKUP_PREFIX = 'sqlite-';

const SQLITE_DATABASE_EXTENSIONS = ['.db', '.sqlite', '.sqlite3'];
const SIDECAR_SUFFIXES = ['-wal', '-shm', '-journal'] as const;
const BACKUP_SAMPLE_SIZE = 4096;
const SCHEMA_DETECTION_BUFFER_SIZE = 256 * 1024;
const SQLITE_HEADER = 'SQLite format 3\0';
const SQL_PREFIX_TOKENS =
  /--[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|'(?:[^']|'')*(?:'|$)|"(?:[^"]|"")*(?:"|$)|`(?:[^`]|``)*(?:`|$)|\[[^\]]*(?:\]|$)|\w+|\S/g;
const SQL_SETUP_STATEMENTS = /^(?:PRAGMA|BEGIN|SAVEPOINT)$/i;
const SQL_DUMP_STATEMENTS = [
  /^CREATE\s+(?:(?:TEMP(?:ORARY)?|UNIQUE|VIRTUAL)\s+)?(?:TABLE|INDEX|VIEW|TRIGGER)\b/i,
  /^(?:INSERT(?:\s+OR\s+\w+)?|REPLACE)\s+INTO\b/i,
  /^DROP\s+(?:TABLE|INDEX|VIEW|TRIGGER)\b/i,
];

function readBackupPrefix(filePath: string, length: number): Buffer {
  const buffer = Buffer.alloc(length);
  const fd = openSync(filePath, 'r');
  try {
    const bytesRead = readSync(fd, buffer, 0, buffer.length, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    closeSync(fd);
  }
}

function backupFormatForName(name: string): RestoreFormat {
  return SQLITE_DATABASE_EXTENSIONS.includes(extname(name).toLowerCase()) ? 'sqlite-db' : 'sql';
}

function startsWithSqlDump(prefix: string): boolean {
  const statement: string[] = [];
  let inSetupStatement = false;
  for (const [token] of prefix.matchAll(SQL_PREFIX_TOKENS)) {
    if (token.startsWith('--') || token.startsWith('/*')) continue;

    if (inSetupStatement) {
      inSetupStatement = token !== ';';
      continue;
    }

    if (statement.length === 0 && SQL_SETUP_STATEMENTS.test(token)) {
      inSetupStatement = true;
      continue;
    }
    if (statement.length === 0 && token === ';') continue;

    statement.push(token);
    if (statement.length === 4) break;
  }

  const start = statement.join(' ');
  return SQL_DUMP_STATEMENTS.some((pattern) => pattern.test(start));
}

function matchesBackupFormat(filePath: string, format: RestoreFormat): boolean {
  if (format === 'sqlite-db') {
    return readBackupPrefix(filePath, SQLITE_HEADER.length).toString('utf8') === SQLITE_HEADER;
  }

  const prefix = readBackupPrefix(filePath, BACKUP_SAMPLE_SIZE).toString('utf8');
  return startsWithSqlDump(prefix);
}

export function listSqliteBackups(dir: string): SqliteBackup[] {
  if (!existsSync(dir)) {
    return [];
  }

  const backups: SqliteBackup[] = [];
  for (const name of readdirSync(dir)) {
    const filename = name.toLowerCase();
    if (
      !filename.startsWith(SQLITE_BACKUP_PREFIX) ||
      SIDECAR_SUFFIXES.some((suffix) => filename.endsWith(suffix))
    ) {
      continue;
    }

    const path = resolve(dir, name);
    const stats = statSync(path);
    if (stats.isFile() && matchesBackupFormat(path, backupFormatForName(name))) {
      backups.push({ path, name, mtime: stats.mtimeMs, size: stats.size });
    }
  }
  return backups.sort((a, b) => b.mtime - a.mtime);
}

export function inferRestoreFormat(filePath: string): RestoreFormat {
  const header = readBackupPrefix(filePath, 2);

  if (header[0] === 0x1f && header[1] === 0x8b) {
    throw new Error('Gzip backups must be decompressed before restoring.');
  }

  return backupFormatForName(filePath);
}

export function detectSchemaVersion(filePath: string, format: RestoreFormat): string | null {
  if (format !== 'sql') {
    return null;
  }

  const sample = readBackupPrefix(filePath, SCHEMA_DETECTION_BUFFER_SIZE).toString('utf8');

  const matches = Array.from(
    sample.matchAll(
      /INSERT INTO ["`]?__drizzle_migrations["`]?(?:\s*\([^)]*\))?\s*VALUES\s*\([^)]*'([^']+)'/gi
    )
  );
  return matches.at(-1)?.[1] ?? null;
}

export function removeSqliteSidecars(dbPath: string): void {
  for (const suffix of SIDECAR_SUFFIXES) {
    rmSync(`${dbPath}${suffix}`, { force: true });
  }
}

export function deleteSqliteDatabase(dbPath: string): void {
  rmSync(dbPath, { force: true });
  removeSqliteSidecars(dbPath);
}

function withPrivateUmask<T>(run: () => T): T {
  const previous = process.umask(0o077);
  try {
    return run();
  } finally {
    process.umask(previous);
  }
}

/** Checks SQLite integrity and optionally requires a table. */
export function verifyIntegrity(dbPath: string, { requireTables = false } = {}): void {
  const sqlite = new Database(dbPath, { readonly: true });
  try {
    const rows = sqlite
      .query<{ integrity_check: string }, []>('PRAGMA integrity_check')
      .all()
      .map((row) => row.integrity_check);
    if (rows.length !== 1 || rows[0] !== 'ok') {
      throw new Error(`Integrity check failed for ${dbPath}: ${rows.slice(0, 5).join('; ')}`);
    }
    if (
      requireTables &&
      !sqlite.query("SELECT 1 FROM sqlite_schema WHERE type = 'table' LIMIT 1").get()
    ) {
      throw new Error('Backup did not restore any tables.');
    }
  } finally {
    sqlite.close();
  }
}

/**
 * Write a consistent single-file copy of a possibly live database with VACUUM INTO.
 * Unlike a file copy, it includes WAL frames that have not been checkpointed yet.
 */
export function backupDatabase(sourcePath: string, destPath: string): void {
  if (!existsSync(sourcePath)) {
    throw new Error(`SQLite database not found at ${sourcePath}.`);
  }
  if (existsSync(destPath)) {
    throw new Error(`Backup destination already exists: ${destPath}`);
  }

  withPrivateUmask(() => {
    mkdirSync(dirname(destPath), { recursive: true });
    const source = new Database(sourcePath, { readonly: true });
    try {
      source.run('PRAGMA busy_timeout = 5000');
      source.query('VACUUM INTO ?').run(destPath);
    } finally {
      source.close();
    }
  });
  chmodSync(destPath, 0o600);
}

function buildRestoreCandidate(sourcePath: string, format: RestoreFormat, tempPath: string): void {
  if (format === 'sqlite-db') {
    verifyIntegrity(sourcePath);
    backupDatabase(sourcePath, tempPath);
    return;
  }

  // A dump replayed into the live file would merge with or collide against existing rows.
  const fresh = withPrivateUmask(() => new Database(tempPath, { create: true }));
  try {
    fresh.run(readFileSync(sourcePath, 'utf8'));
    if (fresh.inTransaction) {
      throw new Error('SQL backup ended with an open transaction.');
    }
    fresh.run('PRAGMA journal_mode = DELETE');
  } finally {
    fresh.close();
  }
  chmodSync(tempPath, 0o600);
}

/**
 * Replace targetPath with the backup at sourcePath; the server must be stopped first.
 * Builds and verifies a temp file beside the target, clears stale -wal/-shm, then renames.
 */
export function restoreDatabase(
  sourcePath: string,
  format: RestoreFormat,
  targetPath: string
): void {
  const tempPath = `${targetPath}.restore-${process.pid}-${Date.now()}.tmp`;
  mkdirSync(dirname(targetPath), { recursive: true });

  try {
    buildRestoreCandidate(sourcePath, format, tempPath);
    verifyIntegrity(tempPath, { requireTables: true });
    removeSqliteSidecars(tempPath);
    // Old WAL frames replayed onto the restored file would corrupt it.
    removeSqliteSidecars(targetPath);
    renameSync(tempPath, targetPath);
  } catch (error) {
    deleteSqliteDatabase(tempPath);
    throw error;
  }
}
