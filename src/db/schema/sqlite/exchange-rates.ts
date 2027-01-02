import { sqliteTable, text, integer, index, unique } from 'drizzle-orm/sqlite-core';
import { workspaces } from './workspaces';
import { users } from './users';

export const exchangeRates = sqliteTable(
  'exchange_rates',
  {
    id: text('id').primaryKey(),
    workspace_id: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    created_by_user_id: text('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    base_currency: text('base_currency').notNull(),
    quote_currency: text('quote_currency').notNull(),
    month: text('month').notNull(), // YYYY-MM
    rate: text('rate').notNull(), // Quote units per 1 base unit, decimal string, up to 6 places
    created_at: integer('created_at', { mode: 'timestamp' })
      .$defaultFn(() => new Date())
      .notNull(),
    updated_at: integer('updated_at', { mode: 'timestamp' })
      .$defaultFn(() => new Date())
      .notNull(),
  },
  (table) => [
    unique('exchange_rates_ws_pair_month_unique').on(
      table.workspace_id,
      table.base_currency,
      table.quote_currency,
      table.month
    ),
    index('exchange_rates_created_by_user_id_idx').on(table.created_by_user_id),
  ]
);
