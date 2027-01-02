import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import type { APIContext } from 'astro';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDb, resetDb } from '@/db';
import { runSqliteMigrations } from '@/db/migrate';
import { GET } from '@/pages/api/ready';

const originalUrl = process.env.DATABASE_URL;
let dir: string;

async function request(): Promise<Response> {
  return GET({} as APIContext);
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'allowealth-ready-'));
  process.env.DATABASE_URL = join(dir, 'ready.db');
  resetDb();
});

afterEach(() => {
  resetDb();
  process.env.DATABASE_URL = originalUrl;
  rmSync(dir, { recursive: true, force: true });
});

describe('GET /api/ready', () => {
  it('is not ready before the migrations have run', async () => {
    const response = await request();

    expect(response.status).toBe(503);
    expect(await response.text()).toBe('not ready');
  });

  it('is ready without a user, a cookie or a cached answer once the schema is current', async () => {
    runSqliteMigrations(process.env.DATABASE_URL);

    const response = await request();

    expect(response.status).toBe(200);
    expect(await response.text()).toBe('ready');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it('stays ready when a newer release has migrated the database', async () => {
    runSqliteMigrations(process.env.DATABASE_URL);
    getDb().$client.run(
      "INSERT INTO __drizzle_migrations (hash, created_at) VALUES ('next', 9e12)"
    );

    expect((await request()).status).toBe(200);
  });

  it('is not ready when a migration of this release is missing', async () => {
    runSqliteMigrations(process.env.DATABASE_URL);
    getDb().$client.run(
      'DELETE FROM __drizzle_migrations WHERE rowid IN (SELECT rowid FROM __drizzle_migrations LIMIT 1)'
    );

    expect((await request()).status).toBe(503);
  });
});
