# ADR 004: Database schema

How the data model is organised and the rules every table follows. One SQLite schema, defined
with Drizzle in `src/db/schema/sqlite/`, backs every environment through `bun:sqlite`.

> **Rewritten 2026-12-20.** The earlier hand-kept table and column lists had drifted from the
> schema and were replaced by the generated reference below. They remain in git history.

This page holds the design. Two generated files hold the facts:

- [database-schema.md](database-schema.md): every table, column, foreign key and index, with a
  Mermaid diagram per group. It renders on GitHub.
- `database-schema.html` in this folder: drawn diagrams of the financial core, the two money
  lanes and identity, plus the same column reference. Open it in a browser.

Both come from the Drizzle schema. Run `bun run aw db docs` after a schema change and commit the
output. `src/cli/lib/schema-doc/schema-doc.test.ts` fails when either committed file differs from
what the schema generates, when a table is missing from the groups in
`src/cli/lib/schema-doc/reference.ts`, or when a relationship drawn on this page has no matching
foreign key.

## Principles

1. **Workspace isolation.** A workspace is one household's books. Financial rows carry
   `workspace_id` with `ON DELETE CASCADE`, and every service query filters on it.
2. **Attribution.** Most financial rows record `created_by_user_id`. Tables before migration
   0014 require it, and so does `sinking_funds`. `exchange_rates`, `account_cashflows`,
   `account_schedules`, `account_schedule_overrides` and `schedule_receipts` allow null with
   `ON DELETE SET NULL`, so removing a member never blocks a delete. `account_rate_steps` has
   no attribution column. The schema reference lists the rule for each table.
3. **Decimal strings.** Money, rates and percentages are text, never floats. Math runs on
   decimal.js in the app or on integer cents in SQL (ADR 016).
4. **Soft deletes where history matters.** `transactions`, `accounts` and `users` use
   `deleted_at`.
5. **App-generated text ids.** No autoincrement keys. Two tables use a foreign key as their
   primary key to enforce one-to-one: `account_schedules.account_id` and
   `schedule_receipts.transaction_id`.

## Groups

Every table belongs to one group. The groups below match `TABLE_GROUPS`, which the generator
uses, and a test fails when this table names a different set of tables than the schema has.
Counts are in the [schema reference](database-schema.md).

| Group                | Tables                                                                                                                                                                                                       |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Budgeting and ledger | `budget_categories`, `budgets`, `transactions`                                                                                                                                                               |
| Recurring            | `recurring_templates`, `recurring_occurrences`                                                                                                                                                               |
| Accounts, net worth  | `accounts`, `account_categories`, `account_history`, `account_update_reminders`, `account_snapshots`, `account_snapshot_items`                                                                               |
| Analytics and FIRE   | `exchange_rates`, `sinking_funds`, `account_cashflows`                                                                                                                                                       |
| Investment schedule  | `account_schedules`, `account_schedule_overrides`, `account_rate_steps`, `schedule_receipts`                                                                                                                 |
| Workspaces and users | `workspaces`, `workspace_meta`, `workspace_invitations`, `users`, `user_meta`, `mcp_app_passwords`, `audit_logs`                                                                                             |
| Better Auth          | `user`, `session`, `account`, `verification`, `twoFactor`, `passkey`, `oauthClient`, `oauthAccessToken`, `oauthRefreshToken`, `oauthConsent`, `oauthResource`, `oauthClientResource`, `oauthClientAssertion` |
| Legacy               | `sessions`, `password_reset_tokens`, `email_verification_tokens`, `oauth_accounts`, `user_mfa`, `user_mfa_backup_codes`                                                                                      |

Better Auth owns the shape of its tables (camelCase columns). The app keeps its own `users`
table for workspace membership and roles, and every financial table references `users.id`,
never Better Auth's `user`. A hook in `auth.service.ts` inserts the matching `users` row when
Better Auth creates a user. The legacy tables are Lucia-era leftovers kept for migration cleanup.
`user_mfa` and `user_mfa_backup_codes` are no longer exported from the schema index.

## How the money tables connect

Workspace and user keys are left out so the shape is readable. Each line reads "one parent has
many (or one) children" and names the foreign key column.

```mermaid
erDiagram
  account_categories |o--o{ accounts : "category_id"
  budget_categories ||--o{ budgets : "category_id"
  budget_categories |o--o{ transactions : "category_id"
  accounts ||--o{ transactions : "account_id"
  accounts |o--o{ transactions : "to_account_id"
  accounts ||--o{ account_history : "account_id"
  accounts ||--o{ account_snapshot_items : "account_id"
  budget_categories ||--o{ recurring_templates : "category_id"
  accounts ||--o{ recurring_templates : "account_id"
  recurring_templates ||--o{ recurring_occurrences : "template_id"
  transactions |o--o| recurring_occurrences : "transaction_id"
  budget_categories |o--o{ sinking_funds : "linked_category_id"
  accounts ||--o{ account_cashflows : "account_id"
  accounts ||--o| account_schedules : "account_id"
  accounts ||--o{ account_schedule_overrides : "account_id"
  accounts ||--o{ account_rate_steps : "account_id"
  accounts ||--o{ schedule_receipts : "account_id"
  transactions ||--o| schedule_receipts : "transaction_id"
  transactions |o--o{ account_history : "transaction_id"
```

Things the diagram shows that are easy to miss:

- **Transactions and balances are two lanes.** Writing an expense or income does not change
  `accounts.balance`, except on a credit card. Balances change through
  `AccountService.updateBalance` or a transfer (`AccountService.transfer`,
  `TransactionService.create`), which append to `account_history`. A transfer transaction sets
  `account_id` (source) and `to_account_id` and has no category.
- **A history row links to the transfer that wrote it.** `account_history.transaction_id` and
  `balance_change` (signed, in the account's currency) record what a transfer moved, and
  `transfer_side` which side the account was on, so an account that later switches between asset
  and debt keeps the direction it was recorded with. Editing or
  deleting the transfer reverses exactly that. A transfer from a CSV import
  has no linked rows because it never moved a balance, so changing it moves none. The same goes
  for transfers sent to `POST /api/transactions` before that call moved balances. When
  `TransactionService.create` finds a balance recorded for the transfer's day or later, that side
  does not move: its linked row has a null `balance_change`, and later edits leave it alone. For
  the same day the caller can say otherwise (`already_included_in`), and the Transfer form asks. A row without `transaction_id` is a balance someone set. A correction to an earlier
  transfer rewrites the linked rows that follow it and stops at the first balance someone set.
  Rows noted `Exchange edited` or `Exchange deleted` from before migration 0023 have no link and
  count as set balances here.
- **A card balance is worked out, and its opening point covers a whole day.** What is owed is
  `initial_balance` at the end of `card_balance_as_of` plus every later entry. When someone says
  that an entry of that day or before is not in it, the card's history row for the entry gets
  `account_history.not_in_entered_balance`, and the entry counts as later. Entering the balance
  again clears the column. A card bill is never stored: `CreditCardBillService` shares the payments out
  on every read, and the unpaid bills never add up to more than is owed.
- **A holding is an account.** Bonds and time deposits are rows in `accounts`. The investment
  schedule adds a 1:1 side table, `account_schedules`, keyed by `account_id`, so `accounts` has
  no schedule columns. Overrides (one hand-typed amount per account and month) and rate steps
  (one rate per account and start date) hang off the same account.
- **A receipt link ties one transaction to one holding and one payment month.**
  `schedule_receipts` is keyed by `transaction_id`, so a transaction pays at most one holding.
  `due_month` is set only when the money arrived in a later month than it was due. Whether a
  link still counts is checked on every read (ADR 018).
- **Recurring and the schedule are separate.** Recurring templates generate occurrences, and
  confirming one writes one transaction (`recurring_occurrences.transaction_id`, unique). No
  table links a schedule or a receipt to a recurring template. The expense half of the schedule
  page reads recurring templates directly. Whether scheduled income should link to recurring
  income is an open question for later work.
- **Two ledgers for an account's money.** `transactions` records spending and income.
  `account_cashflows` records contributions, withdrawals and valuations that no transfer
  recorded, for cost basis and XIRR (ADR 016).

## Settings stored as meta

`workspace_meta` and `user_meta` are key-value stores. Keys are checked against an allowlist in
the service layer (`src/lib/constants/workspace-meta-keys.ts` for workspaces). Workspace keys:
`currency`, `secondary_currency`, `week_start`, `monthly_income`, `forecast_monthly_topup`,
`forecast_annual_rate`, `onboarding_expense_skipped`, `timezone`, `fire_settings`,
`schedule_settings` and `hide_decimals`. `fire_settings` and `schedule_settings` hold one
validated JSON record each: the FIRE plan (ADR 016) and the schedule's capital gain category list
(ADR 018). `hide_decimals` is a JSON list of currency codes shown in whole units.

## Column conventions

### Money and rates

```typescript
amount: text('amount').notNull(); // "123.45"
```

Never `real`. SQL sums go through `sumAmount()` or `sumMoney(moneyCents(...))` in
`src/services/base/money-sql.ts`, which add integer cents. `SUM(CAST(amount AS NUMERIC))` turns
`'10.10'` into a float and drifts.

### Timestamps

Seconds since the epoch, filled by Drizzle on insert:

```typescript
created_at: integer('created_at', { mode: 'timestamp' })
  .$defaultFn(() => new Date())
  .notNull();
```

Do not give a seconds column a SQL `.default()`: Drizzle inlines a SQL default into the INSERT
ahead of `$defaultFn`. `audit_logs.created_at` is the one millisecond column
(`mode: 'timestamp_ms'`, SQL default `sqliteTimestampMsNow`).

No column uses `$onUpdate`. A service that changes a row sets `updated_at: new Date()` itself.

Known drift: the first CREATE TABLE migrations gave every seconds column a millisecond SQL
default, and the DDL still has it. The Drizzle snapshot from migration 0005 on does not, so
`drizzle-kit generate` stays clean. Only a raw SQL insert that omits the column hits the old
default. Migration `0005_repair_ms_timestamps` converts rows written that way.

### Calendar dates and months

Dates that belong to the workspace calendar, not to an instant, are text:

- `YYYY-MM-DD`: recurring `start_date` and `due_date`, `account_cashflows.flow_date`, schedule
  `purchase_date`, `first_payment_date`, `maturity_date` and `disposed_on`, rate step
  `effective_from`.
- `YYYY-MM`: `exchange_rates.month`, `sinking_funds.start_month`, override `month`,
  `schedule_receipts.due_month`.

Text dates sort and compare correctly as strings, which the schedule code relies on.

### Enums and booleans

```typescript
type: text('type', { enum: ['expense', 'income'] }).notNull();
is_active: integer('is_active', { mode: 'boolean' }).default(true).notNull();
currency: text('currency').notNull(); // validated in the service layer
```

Currency stays open text. The allowed list lives in `src/lib/constants/currency.ts`.

## Multi-currency

Every money row stores its own `currency`. The workspace has a primary currency and an optional
secondary one in `workspace_meta`. Since migration 0014, `exchange_rates` stores one spot rate
per workspace, currency pair and month. Reports convert a month's cash flow at that month's rate
and balances at the latest rate. ADR 012 covers display; ADR 016 covers the rate lookup order.

## Migrations

Migrations live in `drizzle/sqlite/` and run with `bun run db:migrate`. The history was reset on
2026-03-10, so `0000` is a single baseline and everything after it is incremental.
When the database has fewer migrations than `EXPECTED_MIGRATION_COUNT` in
`src/db/migration-constants.ts`, the migration guard sends a super admin to `/upgrade` and shows
everyone else a maintenance page. See ADR 007 and the
[database migrations guide](../../apps/docs/src/content/docs/developers/database-migrations.md).

Rules that bite:

- Generate with `bun run db:generate`. Never edit a migration by hand and never use
  `drizzle-kit push`.
- A new NOT NULL column needs a default, or `ALTER TABLE ADD COLUMN` fails on a table with rows.
- The FIRE and schedule migrations (0014 to 0016) only add tables, indexes and columns. Rolling
  the code back leaves them unused.

## Query rules

- Filter by `workspace_id` in every query.
- Exclude soft-deleted rows: `isNull(transactions.deleted_at)`.
- Drizzle relational queries return `null` for a null foreign key, so read relations with `?.`.
  A transfer has no category.
- Services reach tables through `getActiveSchema()`, not direct table imports.
- Multi-step writes go through `runTransaction()` with a synchronous callback.

## Related

- [database-schema.md](database-schema.md): generated table and column reference
- [ADR 006](006-database-connection-architecture.md): connection and pragmas
- [ADR 007](007-database-migrations.md): migrations
- [ADR 012](012-multi-currency-support.md): multi-currency display
- [ADR 014](014-recurring-frequency-forecast.md): recurring frequencies
- [ADR 016](016-fire-analytics.md): FX rates, analytics and FIRE
- [ADR 018](018-investment-schedule.md): investment schedule
