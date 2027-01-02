import { sqliteTable, text, integer, index } from 'drizzle-orm/sqlite-core';
import { workspaces } from './workspaces';
import { users } from './users';

export const categories = sqliteTable(
  'budget_categories',
  {
    id: text('id').primaryKey(),
    workspace_id: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    created_by_user_id: text('created_by_user_id')
      .notNull()
      .references(() => users.id),
    name: text('name').notNull(),
    type: text('type', { enum: ['expense', 'income'] }).notNull(),
    income_source_type: text('income_source_type', { enum: ['active', 'passive', 'other'] })
      .default('other')
      .notNull(),
    intent: text('intent', {
      enum: ['consumption', 'fixed_obligation', 'pass_through', 'forced_savings'],
    })
      .default('consumption')
      .notNull(),
    description: text('description'), // Optional description, max 200 chars (validated at API layer)
    icon: text('icon').default('tag').notNull(), // Lucide icon name
    color: text('color').default('bg-neutral').notNull(), // Semantic theme color class
    is_active: integer('is_active', { mode: 'boolean' }).default(true).notNull(),
    created_at: integer('created_at', { mode: 'timestamp' })
      .$defaultFn(() => new Date())
      .notNull(),
    updated_at: integer('updated_at', { mode: 'timestamp' })
      .$defaultFn(() => new Date())
      .notNull(),
  },
  (table) => [
    index('budget_categories_workspace_id_idx').on(table.workspace_id),
    index('budget_categories_created_by_user_id_idx').on(table.created_by_user_id),
  ]
);
