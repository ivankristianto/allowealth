import { sqliteTable, text, integer, index } from 'drizzle-orm/sqlite-core';
import { workspaces } from './workspaces';
import { users } from './users';
import { categories } from './categories';

export const sinkingFunds = sqliteTable(
  'sinking_funds',
  {
    id: text('id').primaryKey(),
    workspace_id: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    created_by_user_id: text('created_by_user_id')
      .notNull()
      .references(() => users.id),
    name: text('name').notNull(),
    target_amount: text('target_amount').notNull(),
    monthly_allocation: text('monthly_allocation').notNull(),
    currency: text('currency').notNull(),
    linked_category_id: text('linked_category_id').references(() => categories.id, {
      onDelete: 'set null',
    }),
    start_month: text('start_month').notNull(), // YYYY-MM, the first month an allocation accrues
    is_active: integer('is_active', { mode: 'boolean' }).default(true).notNull(),
    created_at: integer('created_at', { mode: 'timestamp' })
      .$defaultFn(() => new Date())
      .notNull(),
    updated_at: integer('updated_at', { mode: 'timestamp' })
      .$defaultFn(() => new Date())
      .notNull(),
  },
  (table) => [
    index('sinking_funds_workspace_id_idx').on(table.workspace_id),
    index('sinking_funds_created_by_user_id_idx').on(table.created_by_user_id),
    index('sinking_funds_linked_category_id_idx').on(table.linked_category_id),
  ]
);
