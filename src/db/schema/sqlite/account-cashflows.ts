import { sqliteTable, text, integer, index } from 'drizzle-orm/sqlite-core';
import { workspaces } from './workspaces';
import { users } from './users';
import { accounts } from './accounts';

export const accountCashflows = sqliteTable(
  'account_cashflows',
  {
    id: text('id').primaryKey(),
    workspace_id: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    account_id: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    created_by_user_id: text('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    type: text('type', { enum: ['contribution', 'withdrawal', 'valuation'] }).notNull(),
    amount: text('amount').notNull(),
    currency: text('currency').notNull(),
    flow_date: text('flow_date').notNull(), // YYYY-MM-DD in the workspace calendar
    notes: text('notes'),
    created_at: integer('created_at', { mode: 'timestamp' })
      .$defaultFn(() => new Date())
      .notNull(),
    updated_at: integer('updated_at', { mode: 'timestamp' })
      .$defaultFn(() => new Date())
      .notNull(),
  },
  (table) => [
    index('account_cashflows_ws_account_date_idx').on(
      table.workspace_id,
      table.account_id,
      table.flow_date
    ),
    index('account_cashflows_account_id_idx').on(table.account_id),
    index('account_cashflows_created_by_user_id_idx').on(table.created_by_user_id),
  ]
);
