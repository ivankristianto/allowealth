import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { MIGRATIONS_DIR } from '@/db/migrate';
import { countRows, createMemoryDb, seedWorkspaceOwner } from './memory-db';
import { applyMigrations } from './migrations';

const schemaOf = (raw: Database) =>
  raw.query('SELECT type, name, tbl_name, sql FROM sqlite_schema ORDER BY type, name').all();

const appliedMigrations = (raw: Database) =>
  raw.query('SELECT hash, created_at FROM __drizzle_migrations ORDER BY created_at').all();

describe('createMemoryDb', () => {
  for (const run of ['first', 'second']) {
    test(`the ${run} test to insert the same workspace starts from an empty database`, () => {
      const { raw } = createMemoryDb();
      expect(countRows(raw, 'workspaces')).toBe(0);

      seedWorkspaceOwner(raw, 'ws-1', 'user-1');

      expect(countRows(raw, 'workspaces')).toBe(1);
    });
  }

  test('open databases do not see each other, in rows or in schema', () => {
    const one = createMemoryDb().raw;
    const two = createMemoryDb().raw;

    seedWorkspaceOwner(one, 'ws-1', 'user-1');
    one.run('CREATE TABLE only_in_one (id TEXT)');
    one.run('DELETE FROM __drizzle_migrations');

    const three = createMemoryDb().raw;
    for (const other of [two, three]) {
      expect(countRows(other, 'users')).toBe(0);
      expect(countRows(other, 'sqlite_schema', "name = 'only_in_one'")).toBe(0);
      expect(countRows(other, '__drizzle_migrations')).toBeGreaterThan(0);
    }
  });

  test('has the schema and history of a database migrated from the migration files', () => {
    const migrated = new Database(':memory:');
    applyMigrations(migrated);
    const { raw } = createMemoryDb();

    expect(schemaOf(raw)).toEqual(schemaOf(migrated));
    expect(appliedMigrations(raw)).toEqual(appliedMigrations(migrated));
    expect(appliedMigrations(raw)).toHaveLength(
      readdirSync(MIGRATIONS_DIR).filter((file) => file.endsWith('.sql')).length
    );
  });

  test('enforces foreign keys', () => {
    const { raw } = createMemoryDb();
    expect(() =>
      raw.run(`INSERT INTO workspace_meta (id, workspace_id, meta_key, meta_value)
      VALUES ('m1', 'missing', 'k', 'v')`)
    ).toThrow('FOREIGN KEY constraint failed');
  });
});
