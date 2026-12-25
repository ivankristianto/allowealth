import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { Database } from 'bun:sqlite';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import * as sqliteSchema from '@/db/schema/sqlite';
import { ReportService } from '@/services/report.service';

const ANCHOR = '2026-12-15';
const SEED = '7';
const SALTED_HASH_COLUMNS = new Set(['users.password_hash', 'account.password']);
const SEED_TIMEOUT_MS = 60_000;

let scratch = '';
let templateDb = '';

function seedInto(name: string, flags: string[], timeZone = 'UTC'): string {
  const dbPath = join(scratch, `${name}.sqlite`);
  copyFileSync(templateDb, dbPath);
  execFileSync('bun', ['run', 'src/db/seed/index.ts', '--yes', ...flags], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: dbPath, TZ: timeZone },
    stdio: 'ignore',
  });
  return dbPath;
}

function dumpTables(dbPath: string): Record<string, string[]> {
  const sqlite = new Database(dbPath, { readonly: true });
  try {
    const tables = sqlite
      .query<{ name: string }, []>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '__drizzle%' ORDER BY name"
      )
      .all()
      .map((row) => row.name);
    return Object.fromEntries(
      tables.map((table) => {
        const rows = sqlite.query<Record<string, unknown>, []>(`SELECT * FROM "${table}"`).all();
        const comparable = rows.map((row) =>
          JSON.stringify(
            Object.entries(row).filter(([column]) => !SALTED_HASH_COLUMNS.has(`${table}.${column}`))
          )
        );
        return [table, comparable.sort()];
      })
    );
  } finally {
    sqlite.close();
  }
}

function countRows(dbPath: string, sql: string): number {
  const sqlite = new Database(dbPath, { readonly: true });
  try {
    return sqlite.query<{ count: number }, []>(sql).get()?.count ?? 0;
  } finally {
    sqlite.close();
  }
}

const FEATURE_COVERAGE: Array<[feature: string, sql: string]> = [
  [
    'admin and member users',
    "SELECT COUNT(*) AS count FROM users WHERE role IN ('admin', 'member')",
  ],
  ['passkeys', 'SELECT COUNT(*) AS count FROM passkey'],
  ['monthly budgets', 'SELECT COUNT(*) AS count FROM budgets'],
  ['income transactions', "SELECT COUNT(*) AS count FROM transactions WHERE type = 'income'"],
  ['expense transactions', "SELECT COUNT(*) AS count FROM transactions WHERE type = 'expense'"],
  [
    'transfers in one currency',
    "SELECT COUNT(*) AS count FROM transactions WHERE type = 'transfer' AND to_amount IS NULL",
  ],
  [
    'member-entered transactions',
    "SELECT COUNT(*) AS count FROM transactions t JOIN users u ON u.id = t.created_by_user_id WHERE u.role = 'member'",
  ],
  [
    'activity on the secondary currency account',
    "SELECT COUNT(*) AS count FROM transactions t JOIN accounts a ON a.id = t.account_id WHERE a.currency = 'USD' AND t.type IN ('income', 'expense')",
  ],
  [
    'exchanges between currencies',
    "SELECT COUNT(*) AS count FROM transactions WHERE type = 'transfer' AND to_amount IS NOT NULL AND to_currency <> currency",
  ],
  [
    'credit card with bill terms',
    "SELECT COUNT(*) AS count FROM accounts WHERE type = 'credit_card' AND statement_day IS NOT NULL AND due_day IS NOT NULL AND card_bills_from IS NOT NULL",
  ],
  [
    'card bill payments tied to a statement',
    "SELECT COUNT(*) AS count FROM transactions WHERE type = 'transfer' AND card_statement_date IS NOT NULL",
  ],
  ['edited transactions', "SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'update'"],
  ['deleted transactions', "SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'delete'"],
  [
    'soft-deleted transactions',
    'SELECT COUNT(*) AS count FROM transactions WHERE deleted_at IS NOT NULL',
  ],
  ['closed account', "SELECT COUNT(*) AS count FROM accounts WHERE status = 'closed'"],
  [
    'custom account category in use',
    'SELECT COUNT(*) AS count FROM accounts a JOIN account_categories c ON c.id = a.category_id WHERE c.is_system = 0',
  ],
  [
    'active recurring templates',
    "SELECT COUNT(*) AS count FROM recurring_templates WHERE status = 'active'",
  ],
  [
    'paused recurring template',
    "SELECT COUNT(*) AS count FROM recurring_templates WHERE status = 'paused'",
  ],
  [
    'cancelled recurring template',
    "SELECT COUNT(*) AS count FROM recurring_templates WHERE status = 'cancelled'",
  ],
  [
    'installment template',
    'SELECT COUNT(*) AS count FROM recurring_templates WHERE is_installment = 1',
  ],
  [
    'confirmed occurrences',
    "SELECT COUNT(*) AS count FROM recurring_occurrences WHERE status = 'confirmed'",
  ],
  [
    'skipped occurrences',
    "SELECT COUNT(*) AS count FROM recurring_occurrences WHERE status = 'skipped'",
  ],
  [
    'cost basis contributions',
    "SELECT COUNT(*) AS count FROM account_cashflows WHERE type = 'contribution'",
  ],
  [
    'cost basis withdrawal',
    "SELECT COUNT(*) AS count FROM account_cashflows WHERE type = 'withdrawal'",
  ],
  [
    'investment valuations',
    "SELECT COUNT(*) AS count FROM account_cashflows WHERE type = 'valuation'",
  ],
  ['holding schedules', 'SELECT COUNT(*) AS count FROM account_schedules'],
  [
    'time deposit schedules',
    "SELECT COUNT(*) AS count FROM account_schedules WHERE instrument_group = 'time_deposit'",
  ],
  ...(
    [
      ['matured', `s.maturity_date <= '${ANCHOR}'`],
      [
        'maturing within a month',
        `s.maturity_date > '${ANCHOR}' AND s.maturity_date <= date('${ANCHOR}', '+1 month')`,
      ],
      ['maturing later', `s.maturity_date > date('${ANCHOR}', '+1 month')`],
    ] as const
  ).map(([state, condition]): [string, string] => [
    `time deposit account, ${state}`,
    `SELECT COUNT(*) AS count FROM accounts a
     JOIN account_categories c ON c.id = a.category_id AND c.name = 'Time Deposit' AND c.is_system = 1
     JOIN account_schedules s ON s.account_id = a.id AND s.instrument_group = 'time_deposit'
     WHERE a.type = 'time_deposit' AND ${condition}`,
  ]),
  [
    'monthly time deposit with received interest',
    `SELECT COUNT(*) AS count FROM accounts a
     JOIN account_schedules s ON s.account_id = a.id AND s.frequency = 'monthly'
     WHERE a.type = 'time_deposit' AND s.payout_account_id IS NOT NULL
       AND EXISTS (SELECT 1 FROM schedule_receipts r WHERE r.account_id = a.id)`,
  ],
  [
    "last month's unpaid recurring bill",
    `SELECT COUNT(*) AS count FROM recurring_occurrences o
     JOIN recurring_templates t ON t.id = o.template_id
     WHERE t.type = 'expense' AND t.status = 'active' AND o.status = 'pending'
       AND substr(o.due_date, 1, 7) = strftime('%Y-%m', date('${ANCHOR}', 'start of month', '-1 month'))`,
  ],
  ['schedule rate change', 'SELECT COUNT(*) AS count FROM account_rate_steps'],
  ['schedule hand-edited month', 'SELECT COUNT(*) AS count FROM account_schedule_overrides'],
  ['schedule receipt links', 'SELECT COUNT(*) AS count FROM schedule_receipts'],
  [
    'dividends as passive income on Schedule',
    "SELECT COUNT(*) AS count FROM transactions t JOIN budget_categories c ON c.id = t.category_id WHERE c.name = 'Dividends' AND c.income_source_type = 'passive' AND t.type = 'income'",
  ],
  ['monthly exchange rates', 'SELECT COUNT(*) AS count FROM exchange_rates'],
  ['sinking funds', 'SELECT COUNT(*) AS count FROM sinking_funds'],
  [
    'FIRE settings',
    "SELECT COUNT(*) AS count FROM workspace_meta WHERE meta_key = 'fire_settings'",
  ],
  ['account balance history', 'SELECT COUNT(*) AS count FROM account_history'],
  ['account update reminders', 'SELECT COUNT(*) AS count FROM account_update_reminders'],
  ['month-end snapshots', 'SELECT COUNT(*) AS count FROM account_snapshot_items'],
  [
    'hide decimals setting (behind --hide-decimals)',
    "SELECT COUNT(*) AS count FROM workspace_meta WHERE meta_key = 'hide_decimals' AND meta_value = '[\"IDR\"]'",
  ],
];

describe('demo seed contract', () => {
  let first = '';
  let firstDump: Record<string, string[]> = {};
  let second = '';
  let otherSeed = '';
  let withHiddenDecimals = '';

  beforeAll(() => {
    scratch = mkdtempSync(join(tmpdir(), 'allowealth-seed-contract-'));
    templateDb = join(scratch, 'template.sqlite');
    execFileSync('bun', ['run', 'db:migrate'], {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: templateDb },
      stdio: 'ignore',
    });
    const flags = [`--anchor=${ANCHOR}`, `--seed=${SEED}`];
    first = seedInto('first', flags, 'Asia/Jakarta');
    firstDump = dumpTables(first);
    second = seedInto('second', flags, 'America/Los_Angeles');
    otherSeed = seedInto('other-seed', [`--anchor=${ANCHOR}`, '--seed=8']);
    withHiddenDecimals = seedInto('hidden-decimals', [...flags, '--hide-decimals=IDR']);
  }, SEED_TIMEOUT_MS);

  afterAll(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  it('writes the same rows for the same anchor and seed in any timezone', () => {
    expect(dumpTables(second)).toEqual(dumpTables(first));
  });

  it('writes different amounts for a different seed', () => {
    expect(dumpTables(otherSeed).transactions).not.toEqual(dumpTables(first).transactions);
  });

  it('ends the data on the anchor date', () => {
    const latest = countRows(
      first,
      "SELECT COUNT(*) AS count FROM transactions WHERE date(transaction_date, 'unixepoch') > '2026-12-15'"
    );
    const months = countRows(
      first,
      "SELECT COUNT(DISTINCT strftime('%Y-%m', transaction_date, 'unixepoch')) AS count FROM transactions"
    );
    expect(latest).toBe(0);
    expect(months).toBe(12);
  });

  it('keeps cash and card balance history at zero or above', () => {
    const negative = `SELECT COUNT(*) AS count FROM account_history h
      JOIN accounts a ON a.id = h.account_id
      WHERE a.account_class <> 'non_liquid' AND a.type <> 'loan' AND CAST(h.balance AS REAL) < 0`;
    for (const dbPath of [first, otherSeed]) {
      expect(countRows(dbPath, negative)).toBe(0);
    }
  });

  it('links every transfer to the balance change it made on both accounts', () => {
    const unlinked = `SELECT COUNT(*) AS count FROM transactions t
      WHERE t.type = 'transfer' AND t.deleted_at IS NULL
        AND (SELECT COUNT(DISTINCT h.transfer_side) FROM account_history h WHERE h.transaction_id = t.id) <> 2`;
    expect(countRows(first, unlinked)).toBe(0);
  });

  it('keeps time deposit history, snapshots and receipts inside each deposit term', () => {
    const outsideTerm = [
      `SELECT COUNT(*) AS count FROM account_history h
       JOIN account_schedules s ON s.account_id = h.account_id AND s.instrument_group = 'time_deposit'
       WHERE date(h.recorded_at, 'unixepoch') < s.purchase_date`,
      `SELECT COUNT(*) AS count FROM account_snapshot_items i
       JOIN account_snapshots p ON p.id = i.snapshot_id
       JOIN account_schedules s ON s.account_id = i.account_id AND s.instrument_group = 'time_deposit'
       WHERE date(p.snapshot_date, 'unixepoch', 'start of month', '+1 month', '-1 day') < s.purchase_date`,
      `SELECT COUNT(*) AS count FROM schedule_receipts r
       JOIN transactions t ON t.id = r.transaction_id
       JOIN account_schedules s ON s.account_id = r.account_id
       WHERE date(t.transaction_date, 'unixepoch') <= s.purchase_date`,
      `SELECT COUNT(*) AS count FROM (
         SELECT r.account_id FROM schedule_receipts r
         JOIN transactions t ON t.id = r.transaction_id
         GROUP BY r.account_id, strftime('%Y-%m', t.transaction_date, 'unixepoch')
         HAVING COUNT(*) > 1
       )`,
    ];
    for (const dbPath of [first, otherSeed]) {
      for (const sql of outsideTerm) expect(countRows(dbPath, sql)).toBe(0);
    }
  });

  it('has spending categories that creep up on Reports', async () => {
    for (const dbPath of [first, otherSeed]) {
      const sqlite = new Database(dbPath, { readonly: true });
      try {
        const reports = new ReportService(drizzle(sqlite, { schema: sqliteSchema }));
        const { categories } = await reports.getCreepingUp(
          sqlite.query<{ id: string }, []>('SELECT id FROM workspaces').get()!.id,
          'IDR',
          'UTC',
          new Date(`${ANCHOR}T12:00:00Z`)
        );
        const names = categories.map(({ name }) => name);
        expect(names).toContain('Utility Bills');
        expect(names).toContain('Housekeeper Salary');
      } finally {
        sqlite.close();
      }
    }
  });

  it('leaves hide decimals off unless a flag asks for it', () => {
    expect(
      countRows(
        first,
        "SELECT COUNT(*) AS count FROM workspace_meta WHERE meta_key = 'hide_decimals'"
      )
    ).toBe(0);
  });

  for (const [feature, sql] of FEATURE_COVERAGE) {
    it(`seeds rows for ${feature}`, () => {
      expect(countRows(withHiddenDecimals, sql)).toBeGreaterThan(0);
    });
  }

  for (const timeZone of ['Pacific/Pago_Pago', 'Pacific/Kiritimati']) {
    it(`defaults the anchor to the UTC day in ${timeZone}`, () => {
      const dbPath = join(scratch, `default-anchor-${timeZone.replace('/', '-')}.sqlite`);
      copyFileSync(templateDb, dbPath);
      const utcDayBefore = new Date().toISOString().slice(0, 10);
      const result = spawnSync('bun', ['run', 'src/db/seed/index.ts', '--yes', '--months=1'], {
        cwd: process.cwd(),
        env: { ...process.env, DATABASE_URL: dbPath, TZ: timeZone },
        encoding: 'utf8',
      });
      const utcDayAfter = new Date().toISOString().slice(0, 10);
      expect(result.status).toBe(0);
      const anchor = /Anchor: (\d{4}-\d{2}-\d{2}),/.exec(result.stdout)?.[1];
      expect([utcDayBefore, utcDayAfter]).toContain(anchor);
    });
  }

  for (const badArgs of [
    ['--anchor', '2026-12-15'],
    ['--months='],
    ['--seed=1e3'],
    ['--seed=4294967296'],
    ['--anchor=2026-02-30'],
    ['--bogus'],
  ]) {
    it(`refuses ${badArgs.join(' ')} before touching the database`, () => {
      const result = spawnSync('bun', ['run', 'src/db/seed/index.ts', '--yes', ...badArgs], {
        cwd: process.cwd(),
        env: { ...process.env, DATABASE_URL: first },
        encoding: 'utf8',
      });
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain(
        badArgs.join(' ').startsWith('--seed=4294967296') ? 'got 4294967296' : '❌'
      );
      expect(dumpTables(first)).toEqual(firstDump);
    });
  }
});
