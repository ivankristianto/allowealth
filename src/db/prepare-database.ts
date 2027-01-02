/* eslint-disable no-console */
import { existsSync, readdirSync, renameSync, rmSync, statfsSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import {
  backupDatabase,
  deleteSqliteDatabase,
  removeSqliteSidecars,
  verifyIntegrity,
} from '@/cli/lib/db-backup';
import { emitEvent, errorFields, startEventStream, stopEventStream } from '@/lib/events';
import { hasPendingMigrations, MIGRATIONS_DIR, runSqliteMigrations } from './migrate';

const BACKUPS_TO_KEEP = 5;
const PARTIAL_SUFFIX = '.partial';
const ABANDONED_AFTER_MS = 10 * 60 * 1000;
const WRITE_LOCK_WAIT_MS = 30_000;

function fileSize(path: string): number {
  return existsSync(path) ? statSync(path).size : 0;
}

function assertRoomForBackup(dbPath: string): void {
  const needed = fileSize(dbPath) + fileSize(`${dbPath}-wal`);
  const { bavail, bsize } = statfsSync(dirname(dbPath));
  if (bavail * bsize < needed) {
    throw new Error(
      `Not enough free space for the pre-migration backup: ${needed} bytes needed, ${bavail * bsize} available.`
    );
  }
}

function backupTimestamp(now: Date): string {
  const [date, time] = now.toISOString().split('T');
  return `${date.replaceAll('-', '')}-${time.slice(0, 8).replaceAll(':', '')}`;
}

export function removeOldBackups(dbPath: string, newBackupPath: string): void {
  const dir = dirname(dbPath);
  const name = basename(dbPath);
  const databases = new Map<string, number>();
  const sidecars: { timestamp: string; path: string }[] = [];

  for (const file of readdirSync(dir)) {
    const timestamp = /\.pre-migration-(\d{8}-\d{6})$/.exec(file)?.[1];
    if (!timestamp) continue;
    const source = file.slice(0, -`.pre-migration-${timestamp}`.length);
    const path = join(dir, file);
    if (source === name && path !== newBackupPath) databases.set(timestamp, statSync(path).mtimeMs);
    if (source === `${name}-wal` || source === `${name}-shm`) sidecars.push({ timestamp, path });
  }

  const newestFirst = [...databases].sort(([, a], [, b]) => b - a).map(([timestamp]) => timestamp);
  const olderToKeep = BACKUPS_TO_KEEP - 1;
  const kept = new Set(newestFirst.slice(0, olderToKeep));
  for (const timestamp of newestFirst.slice(olderToKeep)) {
    rmSync(`${dbPath}.pre-migration-${timestamp}`);
  }
  for (const { timestamp, path } of sidecars) {
    if (!kept.has(timestamp)) rmSync(path);
  }
}

function removeAbandonedBackups(dbPath: string): void {
  const prefix = `${basename(dbPath)}.pre-migration-`;
  for (const file of readdirSync(dirname(dbPath))) {
    if (!file.startsWith(prefix) || !file.endsWith(PARTIAL_SUFFIX)) continue;
    const path = join(dirname(dbPath), file);
    if (
      Date.now() - (statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? Infinity) >
      ABANDONED_AFTER_MS
    )
      deleteSqliteDatabase(path);
  }
}

export function backUpBeforeMigration(
  dbPath: string,
  migrationsFolder: string,
  now = new Date()
): string | null {
  const backupPath = `${dbPath}.pre-migration-${backupTimestamp(now)}`;
  const partialPath = `${backupPath}.${crypto.randomUUID()}${PARTIAL_SUFFIX}`;

  assertRoomForBackup(dbPath);
  try {
    backupDatabase(dbPath, partialPath);
    verifyIntegrity(partialPath);
    const migratedMeanwhile = !hasPendingMigrations(partialPath, migrationsFolder);
    if (migratedMeanwhile) {
      deleteSqliteDatabase(partialPath);
      return null;
    }
    removeSqliteSidecars(partialPath);
    renameSync(partialPath, backupPath);
  } catch (error) {
    deleteSqliteDatabase(partialPath);
    throw error;
  }
  removeOldBackups(dbPath, backupPath);
  return backupPath;
}

export function prepareDatabase(
  dbPath: string,
  migrationsFolder = MIGRATIONS_DIR
): 'up_to_date' | 'success' {
  if (fileSize(dbPath) > 0) {
    removeAbandonedBackups(dbPath);
    if (!hasPendingMigrations(dbPath, migrationsFolder)) {
      console.log('Database is up to date. No backup or migration needed.');
      return 'up_to_date';
    }
    const startedAt = performance.now();
    const backupPath = backUpBeforeMigration(dbPath, migrationsFolder);
    if (!backupPath) {
      console.log('Another container has already migrated the database.');
      return 'up_to_date';
    }
    console.log(
      `Pre-migration backup verified in ${Math.round(performance.now() - startedAt)} ms: ${backupPath}`
    );
  }

  const startedAt = performance.now();
  runSqliteMigrations(dbPath, migrationsFolder, WRITE_LOCK_WAIT_MS);
  console.log(`Migrations applied in ${Math.round(performance.now() - startedAt)} ms.`);
  return 'success';
}

if (import.meta.main) {
  const dbPath = process.env.DATABASE_URL;
  if (!dbPath) {
    console.error('DATABASE_URL is not set. Allowealth will not start.');
    process.exit(1);
  }
  startEventStream();
  const startedAt = performance.now();
  const migration = { actor: 'system', phase: 'migration' };
  try {
    const outcome = prepareDatabase(dbPath);
    const durationMs = performance.now() - startedAt;
    emitEvent('app.lifecycle', { ...migration, outcome, durationMs });
    await stopEventStream();
  } catch (error) {
    console.error('Database update stopped. Allowealth will not start.', error);
    const durationMs = performance.now() - startedAt;
    emitEvent(
      'app.lifecycle',
      { ...migration, outcome: 'failure', durationMs, ...errorFields(error) },
      'fatal'
    );
    await stopEventStream();
    process.exit(1);
  }
}
