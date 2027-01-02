import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createMemoryDb } from '@/db/test-helpers/memory-db';
import { createFinanceFixture } from '@/services/test-helpers/finance-fixtures';

const MIGRATION = resolve(process.cwd(), 'drizzle/sqlite/0022_time_deposits.sql');

const OLD_DEFAULTS: Array<[string, number, boolean]> = [
  ['Bank Account', 1, false],
  ['E-Wallet', 2, false],
  ['Other', 7, false],
  ['Loan', 10, true],
];

describe('0022_time_deposits', () => {
  const memory = createMemoryDb();
  const raw = memory.raw;
  const filed = createFinanceFixture('ws-filed', memory);
  const fresh = createFinanceFixture('ws-fresh', memory);
  const plural = createFinanceFixture('ws-plural', memory);
  createFinanceFixture('ws-unverified', memory);

  const addCategory = (ws: string, owner: string, name: string, order: number, system = true) => {
    const id = `${ws}-${name.toLowerCase().replace(/\W+/g, '-')}`;
    raw.run(
      `INSERT INTO account_categories (id, workspace_id, created_by_user_id, name, is_liability, is_system, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0)`,
      [id, ws, owner, name, name === 'Loan' ? 1 : 0, system ? 1 : 0, order]
    );
    return id;
  };
  const categoryIds = new Map<string, string>();
  for (const fixture of [filed, fresh, plural]) {
    for (const [name, order] of OLD_DEFAULTS) {
      categoryIds.set(
        `${fixture.workspaceId}:${name}`,
        addCategory(fixture.workspaceId, fixture.userId, name, order)
      );
    }
  }
  const customDeposits = addCategory('ws-filed', filed.userId, 'Time Deposit', 0, false);
  const pluralDeposits = addCategory('ws-plural', plural.userId, 'time deposits', 0, false);
  const other = categoryIds.get('ws-filed:Other')!;

  const account = (name: string, type: string, categoryId: string | null) => {
    const id = filed.addAccount({ name, type: type as 'other', balance: '1000' });
    raw.run('UPDATE accounts SET category_id = ? WHERE id = ?', [categoryId, id]);
    return id;
  };
  const withSchedule = (accountId: string, group: string) =>
    raw.run(
      `INSERT INTO account_schedules (account_id, workspace_id, instrument_group, principal, coupon_rate_pct, frequency, purchase_date, maturity_date, created_at, updated_at)
       VALUES (?, 'ws-filed', ?, '1000', '4', 'at_maturity', '2026-01-01', '2026-04-01', 0, 0)`,
      [accountId, group]
    );

  const inCustomCategory = account('Filed under the custom category', 'other', customDeposits);
  const scheduledOther = account('Other with a deposit schedule', 'other', other);
  withSchedule(scheduledOther, 'time_deposit');
  const plainOther = account('Other without a schedule', 'other', other);
  const scheduledBank = account('Bank account with a deposit schedule', 'bank_account', null);
  withSchedule(scheduledBank, 'time_deposit');
  const bondOther = account('Other with a bond schedule', 'other', other);
  withSchedule(bondOther, 'government_bond');

  for (const statement of readFileSync(MIGRATION, 'utf8').split('--> statement-breakpoint')) {
    raw.run(statement);
  }

  const categories = (ws: string) =>
    raw
      .query(
        'SELECT name, sort_order, is_system FROM account_categories WHERE workspace_id = ? ORDER BY sort_order, name'
      )
      .all(ws);
  const accountRow = (id: string) =>
    raw.query('SELECT type, account_class, category_id FROM accounts WHERE id = ?').get(id) as {
      type: string;
      account_class: string;
      category_id: string | null;
    };

  test('a workspace with a custom Time Deposit category gets it as the default one', () => {
    expect(categories('ws-filed')).toEqual([
      { name: 'Bank Account', sort_order: 1, is_system: 1 },
      { name: 'Time Deposit', sort_order: 2, is_system: 1 },
      { name: 'E-Wallet', sort_order: 3, is_system: 1 },
      { name: 'Other', sort_order: 8, is_system: 1 },
      { name: 'Loan', sort_order: 11, is_system: 1 },
    ]);
  });

  test('a workspace without one gets a new default category after Bank Account', () => {
    expect(categories('ws-fresh')).toEqual([
      { name: 'Bank Account', sort_order: 1, is_system: 1 },
      { name: 'Time Deposit', sort_order: 2, is_system: 1 },
      { name: 'E-Wallet', sort_order: 3, is_system: 1 },
      { name: 'Other', sort_order: 8, is_system: 1 },
      { name: 'Loan', sort_order: 11, is_system: 1 },
    ]);
    const { id } = raw
      .query(
        `SELECT id FROM account_categories WHERE workspace_id = 'ws-fresh' AND name = 'Time Deposit'`
      )
      .get() as { id: string };
    expect(id).toMatch(/^[A-Za-z0-9_-]{21}$/);
  });

  test('a custom category named in another case or the plural becomes the default one', () => {
    expect(categories('ws-plural')).toEqual([
      { name: 'Bank Account', sort_order: 1, is_system: 1 },
      { name: 'Time Deposit', sort_order: 2, is_system: 1 },
      { name: 'E-Wallet', sort_order: 3, is_system: 1 },
      { name: 'Other', sort_order: 8, is_system: 1 },
      { name: 'Loan', sort_order: 11, is_system: 1 },
    ]);
    const { id } = raw
      .query(
        `SELECT id FROM account_categories WHERE workspace_id = 'ws-plural' AND name = 'Time Deposit'`
      )
      .get() as { id: string };
    expect(id).toBe(pluralDeposits);
  });

  test('a workspace that has no categories yet is left for its first sign-in to seed', () => {
    expect(categories('ws-unverified')).toEqual([]);
  });

  test('moves Other accounts that are deposits, and nothing else', () => {
    const moved = {
      type: 'time_deposit',
      account_class: 'non_liquid',
      category_id: customDeposits,
    };
    expect(accountRow(inCustomCategory)).toEqual(moved);
    expect(accountRow(scheduledOther)).toEqual(moved);
    expect(accountRow(plainOther)).toEqual({
      type: 'other',
      account_class: 'non_liquid',
      category_id: other,
    });
    expect(accountRow(scheduledBank)).toEqual({
      type: 'bank_account',
      account_class: 'liquid',
      category_id: null,
    });
    expect(accountRow(bondOther).type).toBe('other');
  });
});
