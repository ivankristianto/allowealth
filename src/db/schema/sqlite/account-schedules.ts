import { sqliteTable, text, integer, index, unique } from 'drizzle-orm/sqlite-core';
import { workspaces } from './workspaces';
import { users } from './users';
import { accounts } from './accounts';
import { transactions } from './transactions';

const timestamps = {
  created_at: integer('created_at', { mode: 'timestamp' })
    .$defaultFn(() => new Date())
    .notNull(),
  updated_at: integer('updated_at', { mode: 'timestamp' })
    .$defaultFn(() => new Date())
    .notNull(),
};

// One schedule per account: the account id is the primary key
export const accountSchedules = sqliteTable(
  'account_schedules',
  {
    account_id: text('account_id')
      .primaryKey()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    workspace_id: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    created_by_user_id: text('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    instrument_group: text('instrument_group', {
      enum: ['government_bond', 'corporate_bond', 'time_deposit'],
    }).notNull(),
    principal: text('principal').notNull(), // Face value in the account's currency
    coupon_rate_pct: text('coupon_rate_pct'), // Annual percent as paid; null when frequency is manual
    frequency: text('frequency', {
      enum: ['monthly', 'quarterly', 'semiannual', 'annual', 'at_maturity', 'manual'],
    }).notNull(),
    first_payment_date: text('first_payment_date'), // YYYY-MM-DD, anchors the day and the cycle
    purchase_date: text('purchase_date').notNull(),
    maturity_date: text('maturity_date'),
    disposed_on: text('disposed_on'),
    purchase_price: text('purchase_price'), // Total paid
    // Where the payments land; null until set. Deleting that account clears it, not the schedule
    payout_account_id: text('payout_account_id').references(() => accounts.id, {
      onDelete: 'set null',
    }),
    ...timestamps,
  },
  (table) => [
    index('account_schedules_workspace_id_idx').on(table.workspace_id),
    index('account_schedules_payout_account_id_idx').on(table.payout_account_id),
    index('account_schedules_created_by_user_id_idx').on(table.created_by_user_id),
  ]
);

export const accountScheduleOverrides = sqliteTable(
  'account_schedule_overrides',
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
    month: text('month').notNull(), // YYYY-MM
    amount: text('amount').notNull(), // Zero or more, in the account's currency
    note: text('note'),
    ...timestamps,
  },
  (table) => [
    unique('account_schedule_overrides_account_month_unique').on(table.account_id, table.month),
    index('account_schedule_overrides_ws_month_idx').on(table.workspace_id, table.month),
    index('account_schedule_overrides_created_by_user_id_idx').on(table.created_by_user_id),
  ]
);

export const accountRateSteps = sqliteTable(
  'account_rate_steps',
  {
    id: text('id').primaryKey(),
    workspace_id: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    account_id: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    effective_from: text('effective_from').notNull(), // YYYY-MM-DD
    rate_pct: text('rate_pct').notNull(),
    ...timestamps,
  },
  (table) => [
    unique('account_rate_steps_account_effective_unique').on(
      table.account_id,
      table.effective_from
    ),
    index('account_rate_steps_workspace_id_idx').on(table.workspace_id),
  ]
);

// "This income transaction is a payout of that holding"
export const scheduleReceipts = sqliteTable(
  'schedule_receipts',
  {
    transaction_id: text('transaction_id')
      .primaryKey()
      .references(() => transactions.id, { onDelete: 'cascade' }),
    account_id: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    workspace_id: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    created_by_user_id: text('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    // YYYY-MM the payment was due, when the money arrived in a later month; null means the transaction's own month
    due_month: text('due_month'),
    created_at: timestamps.created_at,
  },
  (table) => [
    index('schedule_receipts_ws_account_idx').on(table.workspace_id, table.account_id),
    index('schedule_receipts_account_id_idx').on(table.account_id),
    index('schedule_receipts_created_by_user_id_idx').on(table.created_by_user_id),
  ]
);
