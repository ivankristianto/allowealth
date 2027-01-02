import { sqliteTable, text, integer, index } from 'drizzle-orm/sqlite-core';
import { accounts } from './accounts';
import { transactions } from './transactions';

export const accountHistory = sqliteTable(
  'account_history',
  {
    id: text('id').primaryKey(),
    account_id: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    balance: text('balance').notNull(), // Stored as string for decimal precision
    notes: text('notes'),
    transaction_id: text('transaction_id').references(() => transactions.id, {
      onDelete: 'set null',
    }),
    balance_change: text('balance_change'),
    transfer_side: text('transfer_side', { enum: ['from', 'to'] }),
    not_in_entered_balance: integer('not_in_entered_balance', { mode: 'boolean' }),
    recorded_at: integer('recorded_at', { mode: 'timestamp' })
      .$defaultFn(() => new Date())
      .notNull(),
  },
  (table) => [
    index('account_history_account_id_idx').on(table.account_id),
    index('account_history_account_recorded_idx').on(table.account_id, table.recorded_at),
    index('account_history_recorded_at_idx').on(table.recorded_at),
    index('account_history_transaction_id_idx').on(table.transaction_id),
  ]
);
