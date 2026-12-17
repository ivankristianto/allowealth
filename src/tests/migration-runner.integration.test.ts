import { describe, expect, it, beforeAll, afterAll } from 'bun:test';
import { Database } from 'bun:sqlite';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { sql } from 'drizzle-orm';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runSqliteMigrations } from '@/db/migrate';
import { EXPECTED_MIGRATION_COUNT } from '@/db/migration-constants';

let tmpDir: string;
let dbCount = 0;

beforeAll(async () => {
  tmpDir = await mkdtemp(join(tmpdir(), 'allowealth-upgrade-test-'));
});

// One file per test, so no test depends on another having migrated the database first.
function freshDbPath(): string {
  dbCount += 1;
  return join(tmpDir, `test-${dbCount}.db`);
}

function migratedDbPath(): string {
  const dbPath = freshDbPath();
  runSqliteMigrations(dbPath);
  return dbPath;
}

afterAll(async () => {
  await rm(tmpDir, { recursive: true, force: true });
});

describe('migration runner integration', () => {
  it('fresh DB has no __drizzle_migrations table', () => {
    const raw = new Database(freshDbPath());
    const db = drizzle(raw);

    // A fresh DB should not have the migrations table
    let hasTable = true;
    try {
      db.all<{ count: number }>(sql`SELECT COUNT(*) as count FROM __drizzle_migrations`);
    } catch {
      hasTable = false;
    }
    raw.close();
    expect(hasTable).toBe(false);
  });

  it('runSqliteMigrations applies all migrations', () => {
    const dbPath = migratedDbPath();

    const raw = new Database(dbPath);
    const result = raw.query('SELECT COUNT(*) as count FROM __drizzle_migrations').get() as {
      count: number;
    };
    raw.close();

    expect(result.count).toBe(EXPECTED_MIGRATION_COUNT);
  });

  it('after migrations, db.all() COUNT query returns expected count', () => {
    const raw = new Database(migratedDbPath());
    const db = drizzle(raw);
    const rows = db.all<{ count: number }>(sql`SELECT COUNT(*) as count FROM __drizzle_migrations`);
    raw.close();

    expect(rows[0]?.count).toBe(EXPECTED_MIGRATION_COUNT);
  });

  it('running migrations again is idempotent', () => {
    const dbPath = migratedDbPath();
    // Should not throw or duplicate entries
    runSqliteMigrations(dbPath);

    const raw = new Database(dbPath);
    const result = raw.query('SELECT COUNT(*) as count FROM __drizzle_migrations').get() as {
      count: number;
    };
    raw.close();

    expect(result.count).toBe(EXPECTED_MIGRATION_COUNT);
  });

  it('records one attributed enrollment event and rolls it back with the passkey', () => {
    const raw = new Database(migratedDbPath());
    try {
      raw.exec(`
        INSERT INTO workspaces (id, name, created_at, updated_at)
          VALUES ('test-space', 'Synthetic workspace', 0, 0);
        INSERT INTO users (id, workspace_id, email, name, role, created_at, updated_at)
          VALUES ('test-user', 'test-space', 'synthetic@example.com', 'Synthetic', 'member', 0, 0);
        INSERT INTO user (id, email, name, createdAt, updatedAt)
          VALUES ('test-user', 'synthetic@example.com', 'Synthetic', 0, 0);
      `);
      const insert = raw.query(`
        INSERT OR IGNORE INTO passkey
          (id, publicKey, userId, credentialID, counter, deviceType, backedUp, createdAt, updatedAt)
        VALUES (?, 'synthetic-public-key', 'test-user', ?, 0, 'singleDevice', 0, 0, 0)
      `);
      insert.run('passkey-1', 'credential-1');
      insert.run('passkey-1', 'credential-1');
      raw.exec('BEGIN');
      insert.run('passkey-2', 'credential-2');
      raw.exec('ROLLBACK');

      expect(
        raw
          .query('SELECT user_id, workspace_id, entity_id, action, entity_type FROM audit_logs')
          .all()
      ).toEqual([
        {
          user_id: 'test-user',
          workspace_id: 'test-space',
          entity_id: 'passkey-1',
          action: 'create',
          entity_type: 'passkey',
        },
      ]);
    } finally {
      raw.close();
    }
  });
});
