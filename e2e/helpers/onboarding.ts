import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CATEGORY_COLOR } from '../../src/lib/category-colors';

const E2E_DB_PATH = fileURLToPath(new URL('../../db/.e2e.db', import.meta.url));

export function ensureOnboardingCompleteForUser(email: string): void {
  execFileSync('bun', [
    '--no-env-file',
    '-e',
    `
    import { Database } from 'bun:sqlite';

    const db = new Database(${JSON.stringify(E2E_DB_PATH)}, { create: false });
    const email = ${JSON.stringify(email.toLowerCase())};
    const now = Date.now();
    const currentDate = new Date();
    const currentMonth = currentDate.getMonth() + 1;
    const currentYear = currentDate.getFullYear();

    const domainUser = db
      .prepare('SELECT id, workspace_id FROM users WHERE email = ? LIMIT 1')
      .get(email);

    if (!domainUser?.id || !domainUser?.workspace_id) {
      throw new Error('Test domain user not found');
    }

    const workspaceId = domainUser.workspace_id;
    const userId = domainUser.id;

    db.prepare(
      "DELETE FROM workspace_meta WHERE workspace_id = ? AND meta_key IN ('currency', 'monthly_income')"
    ).run(workspaceId);

    db.prepare(
      'INSERT INTO workspace_meta (id, workspace_id, meta_key, meta_value, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run('e2e-currency-' + workspaceId, workspaceId, 'currency', 'IDR', now, now);

    db.prepare(
      'INSERT INTO workspace_meta (id, workspace_id, meta_key, meta_value, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(
      'e2e-monthly-income-' + workspaceId,
      workspaceId,
      'monthly_income',
      '10000000',
      now,
      now
    );

    let category = db
      .prepare(
        "SELECT id FROM budget_categories WHERE workspace_id = ? AND type = 'expense' AND is_active = 1 LIMIT 1"
      )
      .get(workspaceId);

    if (!category?.id) {
      category = { id: 'e2e-expense-category-' + workspaceId };
      db.prepare(
        "INSERT INTO budget_categories (id, workspace_id, created_by_user_id, name, type, income_source_type, icon, color, is_active, created_at, updated_at) VALUES (?, ?, ?, 'E2E Expenses', 'expense', 'other', 'tag', '${DEFAULT_CATEGORY_COLOR}', 1, ?, ?)"
      ).run(category.id, workspaceId, userId, now, now);
    }

    let account = db
      .prepare('SELECT id FROM accounts WHERE workspace_id = ? AND deleted_at IS NULL LIMIT 1')
      .get(workspaceId);

    if (!account?.id) {
      account = { id: 'e2e-cash-account-' + workspaceId };
      db.prepare(
        "INSERT INTO accounts (id, workspace_id, created_by_user_id, name, type, account_class, balance, initial_balance, currency, is_cash_account, status, last_updated, created_at, updated_at) VALUES (?, ?, ?, 'E2E Wallet', 'cash', 'liquid', '500000', '500000', 'IDR', 1, 'active', ?, ?, ?)"
      ).run(account.id, workspaceId, userId, now, now, now);
    }

    const budget = db
      .prepare(
        'SELECT id FROM budgets WHERE workspace_id = ? AND category_id = ? AND month = ? AND year = ? AND currency = ? LIMIT 1'
      )
      .get(workspaceId, category.id, currentMonth, currentYear, 'IDR');

    if (!budget?.id) {
      db.prepare(
        "INSERT INTO budgets (id, workspace_id, created_by_user_id, category_id, month, year, budget_amount, currency, is_closed, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, '2500000', 'IDR', 0, ?, ?)"
      ).run(
        'e2e-budget-' + workspaceId,
        workspaceId,
        userId,
        category.id,
        currentMonth,
        currentYear,
        now,
        now
      );
    }

    const transaction = db
      .prepare('SELECT id FROM transactions WHERE workspace_id = ? AND deleted_at IS NULL LIMIT 1')
      .get(workspaceId);

    if (!transaction?.id) {
      db.prepare(
        "INSERT INTO transactions (id, workspace_id, created_by_user_id, category_id, account_id, type, amount, currency, description, transaction_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'expense', '125000', 'IDR', 'E2E onboarding expense', ?, ?, ?)"
      ).run('e2e-transaction-' + workspaceId, workspaceId, userId, category.id, account.id, now, now, now);
    }

    db.close();
  `,
  ]);
}
