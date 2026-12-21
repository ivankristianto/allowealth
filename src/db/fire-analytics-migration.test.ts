import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Database } from 'bun:sqlite';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { migrate } from 'drizzle-orm/bun-sqlite/migrator';
import { runSqliteMigrations } from './migrate';

const MIGRATIONS_DIR = join(process.cwd(), 'drizzle/sqlite');
const TAG = '0014_fire_analytics_fx';

/** Applies every migration before `tag`, in a copy of the folder, so the next one can be tested. */
function migrateToBefore(tag: string, dbPath: string, scratch: string): void {
  const folder = join(scratch, 'migrations-before');
  cpSync(MIGRATIONS_DIR, folder, { recursive: true });
  const journalPath = join(folder, 'meta/_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as {
    entries: Array<{ tag: string }>;
  };
  const cut = journal.entries.findIndex((entry) => entry.tag === tag);
  expect(cut).toBeGreaterThan(0);
  journal.entries = journal.entries.slice(0, cut);
  writeFileSync(journalPath, JSON.stringify(journal));

  const raw = new Database(dbPath);
  try {
    migrate(drizzle(raw), { migrationsFolder: folder });
  } finally {
    raw.close();
  }
}

function seedHousehold(database: Database): void {
  database.run(`INSERT INTO workspaces (id, name) VALUES ('ws-1', 'Household')`);
  database.run(
    `INSERT INTO users (id, workspace_id, email, name, role) VALUES ('u-1', 'ws-1', 'a@example.test', 'A', 'admin')`
  );
  database.run(
    `INSERT INTO budget_categories (id, workspace_id, created_by_user_id, name, type) VALUES
       ('cat-exp', 'ws-1', 'u-1', 'Groceries', 'expense'),
       ('cat-inc', 'ws-1', 'u-1', 'Salary', 'income')`
  );
  database.run(
    `INSERT INTO accounts (id, workspace_id, created_by_user_id, name, type, account_class, balance, currency) VALUES
       ('acc-bank', 'ws-1', 'u-1', 'Checking', 'bank_account', 'liquid', '5000000', 'IDR'),
       ('acc-other', 'ws-1', 'u-1', 'Precious Metal', 'other', 'non_liquid', '9000000', 'IDR')`
  );
  database.run(
    `INSERT INTO transactions (id, workspace_id, created_by_user_id, category_id, account_id, to_account_id, type, amount, currency, transaction_date) VALUES
       ('tx-exp', 'ws-1', 'u-1', 'cat-exp', 'acc-bank', NULL, 'expense', '125000.50', 'IDR', 1735689600),
       ('tx-move', 'ws-1', 'u-1', NULL, 'acc-bank', 'acc-other', 'transfer', '1000000', 'IDR', 1735689600)`
  );
}

describe(`${TAG} migration`, () => {
  let scratch: string;
  let dbPath: string;

  beforeEach(() => {
    scratch = mkdtempSync(join(tmpdir(), 'allowealth-fire-migration-'));
    dbPath = join(scratch, 'fire.db');
  });

  afterEach(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  it('keeps existing rows as they were and gives every category the consumption intent', () => {
    migrateToBefore(TAG, dbPath, scratch);
    const before = new Database(dbPath);
    seedHousehold(before);
    const accountsBefore = before.query('SELECT * FROM accounts ORDER BY id').all();
    const transactionsBefore = before.query('SELECT * FROM transactions ORDER BY id').all();
    before.close();

    runSqliteMigrations(dbPath);

    const after = new Database(dbPath);
    try {
      expect(after.query('SELECT * FROM accounts ORDER BY id').all()).toMatchObject(accountsBefore);
      expect(after.query('SELECT * FROM transactions ORDER BY id').all()).toMatchObject(
        transactionsBefore
      );
      expect(after.query('SELECT id, intent FROM budget_categories ORDER BY id').all()).toEqual([
        { id: 'cat-exp', intent: 'consumption' },
        { id: 'cat-inc', intent: 'consumption' },
      ]);
      expect(after.query('PRAGMA foreign_key_check').all()).toEqual([]);
    } finally {
      after.close();
    }
  });

  it('does not reclassify an existing account of type other', () => {
    migrateToBefore(TAG, dbPath, scratch);
    const before = new Database(dbPath);
    seedHousehold(before);
    before.close();

    runSqliteMigrations(dbPath);

    const after = new Database(dbPath);
    try {
      expect(after.query(`SELECT type FROM accounts WHERE id = 'acc-other'`).get()).toEqual({
        type: 'other',
      });
    } finally {
      after.close();
    }
  });

  it('creates the three new tables empty, with one rate per workspace, pair and month', () => {
    migrateToBefore(TAG, dbPath, scratch);
    const before = new Database(dbPath);
    seedHousehold(before);
    before.close();

    runSqliteMigrations(dbPath);

    const after = new Database(dbPath);
    try {
      for (const table of ['exchange_rates', 'sinking_funds', 'account_cashflows']) {
        expect(after.query(`SELECT COUNT(*) AS n FROM ${table}`).get()).toEqual({ n: 0 });
      }
      const insertRate = (id: string) =>
        after.run(
          `INSERT INTO exchange_rates (id, workspace_id, base_currency, quote_currency, month, rate, created_at, updated_at)
           VALUES (?, 'ws-1', 'USD', 'IDR', '2025-01', '16000', 0, 0)`,
          [id]
        );
      insertRate('rate-1');
      expect(() => insertRate('rate-2')).toThrow(/UNIQUE constraint failed/);
    } finally {
      after.close();
    }
  });

  it('removes a workspace together with its rates, funds and cashflow rows', () => {
    runSqliteMigrations(dbPath);
    const database = new Database(dbPath);
    try {
      database.run('PRAGMA foreign_keys = ON');
      seedHousehold(database);
      database.run(
        `INSERT INTO exchange_rates (id, workspace_id, base_currency, quote_currency, month, rate, created_at, updated_at)
         VALUES ('rate-1', 'ws-1', 'USD', 'IDR', '2025-01', '16000', 0, 0)`
      );
      database.run(
        `INSERT INTO sinking_funds (id, workspace_id, created_by_user_id, name, target_amount, monthly_allocation, currency, linked_category_id, start_month, created_at, updated_at)
         VALUES ('fund-1', 'ws-1', 'u-1', 'School Fees', '100', '10', 'IDR', 'cat-exp', '2025-01', 0, 0)`
      );
      database.run(
        `INSERT INTO account_cashflows (id, workspace_id, account_id, type, amount, currency, flow_date, created_at, updated_at)
         VALUES ('flow-1', 'ws-1', 'acc-other', 'contribution', '100', 'IDR', '2025-01-01', 0, 0)`
      );

      database.run(`DELETE FROM transactions`);
      database.run(`DELETE FROM budget_categories WHERE id = 'cat-exp'`);
      expect(database.query(`SELECT linked_category_id FROM sinking_funds`).get()).toEqual({
        linked_category_id: null,
      });

      database.run(`DELETE FROM sinking_funds`);
      database.run(`DELETE FROM accounts`);
      expect(database.query(`SELECT COUNT(*) AS n FROM account_cashflows`).get()).toEqual({ n: 0 });

      database.run(`DELETE FROM budget_categories`);
      database.run(`DELETE FROM users`);
      database.run(`DELETE FROM workspaces`);
      expect(database.query(`SELECT COUNT(*) AS n FROM exchange_rates`).get()).toEqual({ n: 0 });
    } finally {
      database.close();
    }
  });
});
