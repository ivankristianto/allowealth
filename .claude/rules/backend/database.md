---
paths:
  - 'src/db/**/*.ts'
  - 'src/services/**/*.ts'
  - 'drizzle/**/*.sql'
---

# Database Patterns

## SQLite Architecture

The project uses **SQLite** via `bun:sqlite` with a Drizzle schema.

### Schema Maintenance

**CRITICAL:** All schema changes MUST update the shared SQLite schema and SQLite migration history.

```bash
# 1. Edit shared schema files
# - src/db/schema/sqlite/<table>.ts

# 2. Generate the migration
bun run db:generate

# 3. Apply locally
bun run db:migrate

# 4. Commit schema changes and drizzle/sqlite/
```

### Migration Rules

- ✅ **Use `db:generate` + `db:migrate`** for tracked, incremental changes
- ❌ **Use `drizzle-kit push`** - it leaves `__drizzle_migrations` empty, so the startup migration guard rejects the database; there is no `db:push` script
- ❌ **Create parallel PostgreSQL migration flows** - the codebase no longer supports them
- ❌ **Manually edit migration SQL files** - regenerate instead
- ❌ **Check for double-prefix bugs** during mass replace (`this.schema.this.schema`)
- ✅ **Always add `.default()` when adding NOT NULL columns** - `ALTER TABLE ADD COLUMN ... NOT NULL` without `DEFAULT` fails on non-empty tables in SQLite
- ✅ **Keep a release's migrations under 5 seconds in total on a production-sized database** - they run in one transaction, and the previous release's writes fail after its 5-second `busy_timeout`
- ✅ **Squash broken migrations before committing** - if iterating on schema locally, delete intermediate migrations and regenerate a clean one
- ❌ **Use `parseFloat` chains for financial calculations** - JS floats lose precision; use decimal.js (`@/lib/utils/decimal`) in JS
- ✅ **Sum money in SQL with `sumAmount()` / `sumMoney(moneyCents(...))` from `@/services/base/money-sql`** - they sum integer cents and divide once; put conditions inside: `sumMoney(sql\`CASE WHEN ... THEN ${moneyCents(amount)} ELSE 0 END\`)`
- ❌ **`SUM(CAST(amount AS NUMERIC))`** - SQLite turns `'10.10'` into REAL, so `'10.10' + '20.20'` sums to `30.299999999999997`

### Compatibility with the previous release

The previous release can run on a database that the new release has already migrated. When a change touches a migration, the schema or the values the app stores, meet all three conditions:

1. The release only adds: tables, nullable or defaulted columns, indexes. Removing, renaming, tightening (`NOT NULL`, `UNIQUE`, `CHECK`, foreign keys) or writing a value the last published release cannot read ships at least one release after the code that stopped needing the old form.
2. The new release reads rows that the previous release writes after the migration. A backfill in a migration does not cover those rows.
3. `bun run test:previous-release` exits 0. It fails when a migration removes a column or requires a new one, and it opens the main pages on the last published release, once on its own data after the new migrations and once on the new release's data. It does not submit forms, so check conditions 1 and 2 against the write paths in the diff.

Record a deliberate exception in `e2e/previous-release/exceptions.ts`: one entry per page and database that breaks, one per removed or newly required column, or one marked `outside this check` for anything else. The repository owner approves it on the pull request that adds it. An entry applies to one previous release and means that the old container must stop before the new one starts. The check prints each active entry as a warning, and fails if a listed page works or a listed column did not change.

## Service Pattern

Use `getActiveSchema()` to get the shared SQLite-compatible schema.

```typescript
import { getActiveSchema } from '@/db';

class BudgetService {
  private schema = getActiveSchema();

  async getBudget(id: string) {
    return await this.schema.budgets.findFirst({
      where: eq(this.schema.budgets.id, id),
    });
  }
}
```

**Rules:**

- ✅ **Use `getActiveSchema()` and `this.schema.tableName`** pattern in services
- ❌ **Import tables directly** - breaks the shared schema pattern

## Transaction Patterns

### SQLite

SQLite with Drizzle uses `bun:sqlite`, whose `transaction()` is synchronous. Use `runTransaction()` from `@/db` as the single entry point, and keep the callback synchronous.

```typescript
// ✅ Correct: synchronous callback, sync terminals, async work outside
import { runTransaction } from '@/db';

const existing = await this.db.query.budgets.findMany({ ... }); // async reads before

runTransaction(this.db, (tx) => {
  tx.insert(budgets).values({ ... }).run();
  tx.update(categories).set({ ... }).where(...).run();
  const row = tx.query.budgets.findFirst({ ... }).sync();
});

await invalidateTags([...]); // cache, audit, email after commit

// ❌ Wrong: async callback commits at the first await; later writes autocommit and never roll back
await runTransaction(db, async (tx) => {
  await tx.insert(budgets).values({ ... });
  await tx.update(categories).set({ ... });
});
```

**Rules:**

- ✅ **Use `runTransaction()`, never `db.transaction()` directly** - single entry point for atomic multi-step writes
- ✅ **Wrap multi-step DB operations in transactions** - ensures atomicity
- ✅ **End every statement in the callback with `.run()`, `.get()`, `.all()` or `.sync()`** - a Promise-returning callback is a type error
- ✅ **Move async work outside the transaction** - reads that must happen first, cache invalidation, audit logging, emails
- ✅ **Test rollback against a real database** - `createMemoryDb()` from `@/db/test-helpers/memory-db` plus a `RAISE(ABORT)` trigger; a mocked DB cannot prove a rollback
- ❌ **Wrap a manual `BEGIN`/`COMMIT` around awaits** - the connection is shared, so other requests' writes join the transaction
- ❌ **Add PostgreSQL branches** - the codebase is SQLite-only

## Query Patterns

### Direct Queries vs Cached Data

```typescript
// ✅ Correct: Query directly when schema fields are critical
const budget = await this.schema.budgets.findFirst({
  where: eq(this.schema.budgets.id, budgetId),
});
// Guarantees `id`, `userId`, etc. fields are present

// ❌ Wrong: Rely on cached data for critical operations
const budget = cache.get('budget:overview'); // May be stale or missing fields
```

**Rules:**

- ✅ **Query budgets directly instead of cached overview** - guarantees schema fields like `id` are present
- ❌ **Rely on cached data when schema fields are critical** - cache may be stale

### Avoid Extra Queries

```typescript
// ✅ Correct: Use subqueries or JOINs
const budgets = await db
  .select({
    id: budgets.id,
    spent: sql`(SELECT SUM(amount) FROM transactions WHERE budget_id = budgets.id)`,
  })
  .from(budgets);

// ❌ Wrong: N+1 query problem
const budgets = await db.select().from(budgets);
for (const budget of budgets) {
  const spent = await db.select().from(transactions).where(eq(transactions.budgetId, budget.id));
}
```

**Rules:**

- ❌ **Add extra DB queries as the lazy first solution** - use subqueries or JOINs
- ✅ **Verify ORM-generated SQL with diagnostic queries** - Drizzle `extras` can silently produce wrong SQL

## Input Validation

### Currency Parsing

```typescript
// ✅ Correct: Use Number() with validation
const amount = Number(input);
if (isNaN(amount) || amount < 0) {
  throw new Error('Invalid amount');
}

// ❌ Wrong: parseFloat accepts malformed input
const amount = parseFloat(input); // parseFloat("1,000") → 1, silently corrupts
```

**Rules:**

- ✅ **Validate money strings with `@/lib/validation/amount`** - one strict pattern (digits, up to 2 decimals, no sign) shared by API schemas, CSV imports and services
- ✅ **Use `Number()` instead of `parseFloat()` for validation** - `parseFloat("1,000")` returns `1`, silently corrupts data
- ❌ **Use `parseFloat()` for currency validation** - accepts malformed input like `"100abc"`
- ❌ **Default empty amounts to `'0'`** - silently zeros out budgets, corrupts user data

### CSV Parsing

```typescript
// ✅ Correct: Use proper CSV parser
import { parse } from 'csv-parse/sync';

const content = file.text();
const cleanContent = content.replace(/^\uFEFF/, ''); // Strip BOM
const records = parse(cleanContent, { columns: true });

// ❌ Wrong: Manual split
const lines = content.split('\n');
const values = line.split(','); // Breaks on "Name, LLC" in quoted fields
```

**Rules:**

- ✅ **Parse CSV with proper parser, not `split(',')`** - handles quoted fields containing commas
- ✅ **Strip BOM from CSV files before parsing** - Excel UTF-8 exports include BOM (`\uFEFF`)

### Pagination Inputs

```typescript
// ✅ Correct: Clamp parsed values
const page = Number(input);
const safePage = Number.isFinite(page) && page > 0 ? page : 1;

// ❌ Wrong: Raw parseInt to DB
const offset = parseInt(req.query.page) * limit; // NaN propagates
```

**Rules:**

- ✅ **Clamp `parseInt()` results for pagination params** - `parseInt('abc')` returns `NaN`, propagates through offset calculations; use `Number.isFinite(n) && n > 0 ? n : 1`
- ❌ **Pass raw `parseInt()` to DB `.offset()`/`.limit()`** - NaN/negative values cause undefined DB behavior

### Locale-Aware Currency

```typescript
// ✅ Correct: Detect decimal separator
import { parseCurrency } from '@/lib/formatting';

const amount = parseCurrency('Rp480.000,00', 'IDR'); // → 480000

// ❌ Wrong: Assumes dot as decimal
const amount = parseFloat('Rp480.000,00'.replace(/\D/g, '')); // → 48000000 (wrong!)
```

**Rules:**

- ✅ **Use `parseCurrency` without locale-aware decimal detection** - IDR format `Rp480.000,00` parsed as 48M instead of 480K

## Type Safety

```typescript
// ✅ Correct: Use proper types
interface BudgetRow {
  id: string;
  userId: string;
  amount: number;
}

const budget: BudgetRow = await query();

// ❌ Wrong: Type casting to bypass errors
const budget = (result as any).budget; // Hides real issues
```

**Rules:**

- ❌ **Use `(obj as any).field` when proper typing is available** - use interface references

## Audit/History Queries

```typescript
// ✅ Correct: Only update/delete
const history = await db
  .select()
  .from(budgetHistory)
  .where(inArray(budgetHistory.action, ['update', 'delete']));

// ❌ Wrong: Include create
const history = await db.select().from(budgetHistory); // Shows initial creation too
```

**Rules:**

- ❌ **Include `create` action in history/audit queries** - only `update`/`delete` count
- ❌ **Use fake workspace IDs like `'system'` for audit log fallback** - `audit_logs.workspace_id` has FK constraint on `workspaces.id`; silently fails via `logAuditEvent` catch
- ✅ **Pass `workspaceId: null` for events outside a workspace** (super-admin sign-ins) - `audit_logs.workspace_id` and `user_id` are nullable and `ON DELETE SET NULL`, so rows outlive their workspace and user

## Common Patterns

### Service with Schema

```typescript
import { getActiveSchema } from '@/db';
import { eq } from 'drizzle-orm';

export class BudgetService {
  private schema = getActiveSchema();

  async getBudget(id: string, userId: string) {
    return await this.schema.budgets.findFirst({
      where: eq(this.schema.budgets.id, id) && eq(this.schema.budgets.userId, userId),
    });
  }

  async createBudget(data: NewBudget) {
    return await this.schema.budgets.insert(data);
  }
}
```

### Error Messages

```typescript
// ✅ Correct: A user-facing failure is a ServiceError with a clear message
throw new BudgetServiceError(ServiceErrorCode.VALIDATION_ERROR, 'Budget amount must be positive');

// ✅ Correct: Let unexpected errors (Drizzle, SQLite) propagate; the route logs them
// ❌ Wrong: Fold a database error's message into one the client will see
throw new BudgetServiceError(ServiceErrorCode.VALIDATION_ERROR, `Failed: ${error.message}`);
```

**Rules:**

- ✅ **Surface `ServiceError` messages; log everything else** - Drizzle messages include SQL and bound params

## Drizzle Relational Query Null Safety

When using Drizzle's `with` relations, null foreign keys return `null` for the related object (not excluded from results). Accessing properties on null throws.

```typescript
// ✅ Correct: Null-safe access
const transactions = await db.query.transactions.findMany({
  with: { category: true },
});

return transactions.map((tx) => ({
  id: tx.id,
  categoryName: tx.category?.name ?? 'Uncategorized', // Safe
}));

// ❌ Wrong: Direct access throws on null
return transactions.map((tx) => ({
  id: tx.id,
  categoryName: tx.category.name, // Throws if tx.category is null
}));
```

**Rules:**

- ✅ **Use null-safe access (`?.` and `??`) for all relational query properties** - Drizzle returns `null` when FK is null, not undefined
- ❌ **Access relational properties directly without null check** - transfer transactions have null `category_id`
- ❌ **Wrap service calls in silent catch blocks that return `[]`** - masks real errors, makes debugging impossible

## Schema & Calculation Checklist

- When a new database column changes an API response, follow the [OpenAPI rules](api.md#openapi-documentation).
- ✅ **Exclude debt from account allocation charts** - when adding account classification, ensure allocation/distribution calculations exclude debt consistently (same as portfolio totals)
