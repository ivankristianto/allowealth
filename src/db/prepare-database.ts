/* eslint-disable no-console */
import { existsSync, readdirSync, renameSync, rmSync, statfsSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { backupDatabase, deleteSqliteDatabase, verifyIntegrity } from '@/cli/lib/db-backup';
import { hasPendingMigrations, MIGRATIONS_DIR, runSqliteMigrations } from './migrate';

const BACKUPS_TO_KEEP = 5;
const PARTIAL_SUFFIX = '.partial';
const ABANDONED_AFTER_MS = 60 * 60 * 1000;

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
    if (Date.now() - statSync(path).mtimeMs > ABANDONED_AFTER_MS) deleteSqliteDatabase(path);
  }
}

export function backUpBeforeMigration(dbPath: string, now = new Date()): string {
  const backupPath = `${dbPath}.pre-migration-${backupTimestamp(now)}`;
  const partialPath = `${backupPath}.${crypto.randomUUID()}${PARTIAL_SUFFIX}`;

  removeAbandonedBackups(dbPath);
  assertRoomForBackup(dbPath);
  try {
    backupDatabase(dbPath, partialPath);
    verifyIntegrity(partialPath);
    renameSync(partialPath, backupPath);
  } catch (error) {
    deleteSqliteDatabase(partialPath);
    throw error;
  }
  removeOldBackups(dbPath, backupPath);
  return backupPath;
}

export function prepareDatabase(dbPath: string, migrationsFolder = MIGRATIONS_DIR): void {
  if (fileSize(dbPath) > 0) {
    if (!hasPendingMigrations(dbPath, migrationsFolder)) {
      console.log('Database is up to date. No backup or migration needed.');
      return;
    }
    const startedAt = performance.now();
    const backupPath = backUpBeforeMigration(dbPath);
    console.log(
      `Pre-migration backup verified in ${Math.round(performance.now() - startedAt)} ms: ${backupPath}`
    );
  }

  const startedAt = performance.now();
  runSqliteMigrations(dbPath, migrationsFolder);
  console.log(`Migrations applied in ${Math.round(performance.now() - startedAt)} ms.`);
}

if (import.meta.main) {
  const dbPath = process.env.DATABASE_URL;
  if (!dbPath) {
    console.error('DATABASE_URL is not set. Allowealth will not start.');
    process.exit(1);
  }
  try {
    prepareDatabase(dbPath);
  } catch (error) {
    console.error('Database update stopped. Allowealth will not start.', error);
    process.exit(1);
  }
}
