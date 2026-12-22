import { sqliteTable, text, integer, index } from 'drizzle-orm/sqlite-core';
import { workspaces } from './workspaces';
import { users } from './users';
import { categories } from './categories';
import { accounts } from './accounts';

export const transactions = sqliteTable(
  'transactions',
  {
    id: text('id').primaryKey(),
    workspace_id: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    created_by_user_id: text('created_by_user_id')
      .notNull()
      .references(() => users.id),
    category_id: text('category_id').references(() => categories.id), // Nullable for transfers
    account_id: text('account_id')
      .notNull()
      .references(() => accounts.id), // Source account (where money comes from)
    to_account_id: text('to_account_id').references(() => accounts.id), // Destination account (for transfers only)
    type: text('type', { enum: ['expense', 'income', 'transfer'] }).notNull(),
    amount: text('amount').notNull(), // Stored as string for decimal precision
    currency: text('currency').notNull(),
    to_amount: text('to_amount'),
    to_currency: text('to_currency'),
    description: text('description'),
    card_statement_date: text('card_statement_date'),
    transaction_date: integer('transaction_date', { mode: 'timestamp' }).notNull(),
    updated_by_user_id: text('updated_by_user_id').references(() => users.id),
    deleted_by_user_id: text('deleted_by_user_id').references(() => users.id),
    // The app password that created the row. No foreign key: revoking a token deletes its row.
    created_by_token_id: text('created_by_token_id'),
    deleted_at: integer('deleted_at', { mode: 'timestamp' }),
    created_at: integer('created_at', { mode: 'timestamp' })
      .$defaultFn(() => new Date())
      .notNull(),
    updated_at: integer('updated_at', { mode: 'timestamp' })
      .$defaultFn(() => new Date())
      .notNull(),
  },
  (table) => [
    index('transactions_workspace_id_idx').on(table.workspace_id),
    index('transactions_account_id_idx').on(table.account_id),
    index('transactions_transaction_date_idx').on(table.transaction_date),
    index('transactions_category_id_idx').on(table.category_id),
    index('transactions_ws_type_currency_date_idx').on(
      table.workspace_id,
      table.type,
      table.currency,
      table.transaction_date
    ),
    index('transactions_ws_cat_type_currency_date_idx').on(
      table.workspace_id,
      table.category_id,
      table.type,
      table.currency,
      table.transaction_date
    ),
    index('transactions_ws_user_date_idx').on(
      table.workspace_id,
      table.created_by_user_id,
      table.transaction_date
    ),
    index('transactions_ws_date_idx').on(table.workspace_id, table.transaction_date),
    index('transactions_ws_account_date_idx').on(
      table.workspace_id,
      table.account_id,
      table.transaction_date
    ),
    index('transactions_ws_to_account_date_idx').on(
      table.workspace_id,
      table.to_account_id,
      table.transaction_date
    ),
    index('transactions_to_account_id_idx').on(table.to_account_id),
    index('transactions_created_by_user_id_idx').on(table.created_by_user_id),
    index('transactions_updated_by_user_id_idx').on(table.updated_by_user_id),
    index('transactions_deleted_by_user_id_idx').on(table.deleted_by_user_id),
    index('transactions_created_by_token_id_idx').on(table.created_by_token_id),
  ]
);
