---
paths:
  - '**/*.test.ts'
  - 'e2e/**/*.ts'
  - 'playwright.config.ts'
---

# Testing Patterns

## Testing Strategy

- **Unit tests**: Write first, fail first. Use `bun:test`. >80% coverage on critical paths.
- **Integration tests**: Required for user-facing features.
- **E2E tests**: Business-critical user flows only (see E2E Scope below). Everything finer goes in `bun:test`.

## Test Organization

Use test scope, not personal preference, to decide placement.

**Default layout:**

- `src/**/foo.test.ts` for unit tests tied to one module, component, store, utility, or command
- `tests/integration/**` for multi-module and API route Bun tests
- `tests/architecture/**` for source-shape, markup-contract, and design-system guard tests
- `tests/regression/**` for bug-lock and review-feedback regressions that span multiple files
- `tests/perf/**` for performance and benchmark suites
- `tests/helpers/**` for shared Bun-test helpers
- `e2e/tests/**/*.spec.ts` for Playwright only

**Rules:**

- ✅ **Default to colocated `*.test.ts`** for single-module Bun tests
- ✅ **Use top-level `tests/` scope folders** for cross-cutting Bun tests
- ✅ **Use `.test.ts` for Bun and `.spec.ts` for Playwright** to make runner intent obvious
- ✅ **Mirror the runtime path where practical** - prefer `tests/integration/api/budgets/initialize.test.ts` over flattened names
- ✅ **Keep non-test support code in explicit helper folders** - `tests/helpers/**` or `src/**/test-helpers/**`
- ❌ **Create new `src/**/**tests**` directories\*\* - migrate legacy ones toward the scope-based layout instead
- ❌ **Store non-test files in test folders without a `helpers` segment**
- ❌ **Keep duplicate tests that cover the same contract in multiple paths**

## Unit Testing (bun:test)

```typescript
import { describe, expect, test } from 'bun:test';

describe('BudgetService', () => {
  test('should create budget', async () => {
    const service = new BudgetService();
    const budget = await service.create({
      name: 'Groceries',
      amount: 500000,
      currency: 'IDR',
    });

    expect(budget.name).toBe('Groceries');
    expect(budget.amount).toBe(500000);
  });
});
```

**Rules:**

- ✅ **Write unit tests first** (fail first, then implement)
- ✅ **Use `bun:test`** - not vitest
- ❌ **Skip tests** - all tests must pass before committing
- ✅ **Mock modules with `mockModuleForFile` (`@/lib/test-helpers/mock-module`)** - bare `mock.module` stays active for every later file and `mock.restore()` does not undo it; the helper spreads the real exports and puts them back in `afterAll`. Check with `bun test --randomize --seed=<n>` without `--parallel`: `--parallel` gives every file a fresh global, so it hides leaks between files
- ✅ **Leave shared state as you found it** - call `resetCacheManager()` after swapping methods on the cache singleton (and before tests that assume a fresh one), `setTestEnv(null)` after setting overrides, and restore a redefined global with its original property descriptor (`Object.defineProperty(globalThis, 'document', { value })` alone leaves a read-only property)

## E2E Testing (Playwright)

### E2E Scope

E2E answers one question: can a user still sign in and manage their money? The CI job should finish in under 5 minutes (#433).

- ✅ **Map every E2E test to a critical flow** - sign-in and auth security, email change, adding/editing/deleting transactions, accounts, budgets, recurring confirmation, totals across pages
- ✅ **Create the test's own data** - categories, accounts and users via `e2e/helpers/api-helpers.ts`, found by a unique name
- ✅ **Tag `@mobile` only when the phone layout takes a different path** - the `mobile-chrome` project runs `@mobile` tests only
- ❌ **Depend on seed order, seeded names or the current date** - `playwright.config.ts` pins the timezone to UTC; don't pick "the first card"
- ❌ **Add E2E tests for layout, copy, or per-field variants** - cover those with `bun:test` component or service tests

### Configuration

```typescript
// playwright.config.ts
export default defineConfig({
  workers: 1, // Shared database tests - prevents race conditions
  use: {
    baseURL: 'http://localhost:4321',
  },
  webServer: {
    command: 'bun run dev',
    url: 'http://localhost:4321',
    reuseExistingServer: true,
  },
});
```

**Rules:**

- ✅ **Set Playwright workers=1 for shared database tests** - prevents race conditions
- ✅ **Run E2E against the production build** - the default `webServer` runs `bun run build` then `bun --bun ./dist/server/entry.mjs`, as Docker does; `E2E_SERVER=dev` switches to `astro dev` for a faster local loop
- ❌ **Rely on Playwright's `webServer.env`** when `reuseExistingServer: true` - env block is not applied to already-running server

### Waiting Patterns

```typescript
// ✅ Correct: Use expect.poll() for condition-based waiting
await expect
  .poll(async () => {
    const balance = await page.locator('[data-balance]').textContent();
    return balance === 'Rp500.000';
  })
  .toBeTruthy();

// ✅ Correct: Use waitForResponse() for AJAX updates
await page.click('[data-add-budget]');
await page.waitForResponse((response) => response.url().includes('/api/budgets'));

// ❌ Wrong: Manual loops or waitForTimeout
await page.waitForTimeout(5000); // Flaky
for (let i = 0; i < 10; i++) {
  // Brittle
  await page.waitForTimeout(100);
  if (await page.isVisible('[data-balance]')) break;
}
```

**Rules:**

- ✅ **Use `expect.poll()` for condition-based waiting** - not manual loops or waitForTimeout
- ✅ **Use `waitForResponse()` for AJAX-driven updates** - `waitForPageLoad(domcontentloaded)` fires before client-side fetch/re-render completes
- ✅ **Use `domcontentloaded` instead of `networkidle`** - faster, still reliable

### Page Objects

```typescript
// page-objects/budget-page.ts
export class BudgetPage {
  constructor(private page: Page) {}

  async createBudget(name: string, amount: number) {
    await this.page.click('[data-add-budget]');
    await this.page.fill('[name="name"]', name);
    await this.page.fill('[name="amount"]', amount.toString());
    await this.page.click('[data-submit]');
  }

  async getBudgetName() {
    return await this.page.locator('[data-budget-name]').textContent();
  }
}
```

**Rules:**

- ✅ **Update page objects when UI components change** - select-to-chips, dual-layout, new selectors break existing locators
- ✅ **Use `data-testid` locators over text/CSS class selectors in E2E tests** - `[data-testid="runtime-card"]` survives heading text changes, CSS class renames, and HTML element swaps (`td` → `dt`)
- ✅ **Check E2E tests when refactoring UI** - heading text changes, element type changes (`td` → `dt`), and CSS class renames (`badge-primary` → `badge-accent`) silently break locators

### Hooks and Timeouts

```typescript
import { beforeAll, afterAll } from 'bun:test';

beforeAll(
  async () => {
    // Migrations can exceed the default 5000ms
    await exec('bun run db:migrate');
  },
  30000 // 30 second timeout
);
```

**Rules:**

- ✅ **Increase `beforeAll` hook timeouts for database setup** - `db:migrate` can exceed the default 5000ms; use 30000ms

## Test Data

### Dynamic Dates

```typescript
// ✅ Correct: Use dynamic dates
const currentMonth = new Date().toISOString().slice(0, 7);
const transactions = [
  { date: `${currentMonth}-01`, amount: 100000 },
  { date: `${currentMonth}-15`, amount: 50000 },
];

// ❌ Wrong: Hardcoded dates
const transactions = [
  { date: '2025-02-01', amount: 100000 }, // Fails next month
];
```

**Rules:**

- ✅ **Use dynamic dates for current month in seed data** - not hardcoded

### Password Hashing

```typescript
// ✅ Correct: Remove precomputed hashes when changing algorithms
const users = [
  {
    email: 'test@example.com',
    password: await hashPassword('password123'), // Compute at runtime
  },
];

// ❌ Wrong: Precomputed hash from old algorithm
const users = [
  {
    email: 'test@example.com',
    password: '$2a$10$...', // Fails if algorithm changes
  },
];
```

**Rules:**

- ✅ **Remove precomputed hashes when changing algorithms** - prevents seed mismatches

## Debugging Test Failures

**Follow systematic-debugging skill for test failures:**

1. **Reproduce locally** - Run the exact failing test
2. **Check the error message** - What assertion failed?
3. **Inspect the state** - Use `page.screenshot()`, `console.log()`
4. **Trace the flow** - DB → Service → API → UI
5. **Fix root cause** - Not just the symptom
6. **Verify fix** - Run test again, check related tests

**Rules:**

- ✅ **Follow systematic-debugging skill for test failures** - find root cause
- ✅ **Fix tests before committing, never push with known failures**
- ❌ **Delete tests without replacing coverage**

## Environment Variables

```typescript
// ✅ Correct: Use setTestEnv() to match production code path
import { setTestEnv } from '@/lib/env';

setTestEnv('DATABASE_URL', 'sqlite::memory:');

// ❌ Wrong: Mutate import.meta.env directly
import.meta.env.DATABASE_URL = 'sqlite::memory:'; // Doesn't work in prod
```

**Rules:**

- ❌ **Mutate `import.meta.env` directly in tests** - use `setTestEnv()` to match the production code path
- ❌ **Point `bun test` at a database through `DATABASE_URL`** - Bun loads `.env` first, which can name the real `db/.dev.db`, so the preload (`src/__tests__/setup.ts`) overwrites it with `TEST_DATABASE_URL ?? 'db/.test.db'` and refuses any file name without `.test`. Under `--parallel` each worker gets its own file (`db/.test-w<n>.db`, from `BUN_TEST_WORKER_ID`)
- ✅ **Expect a cheap password hasher in unit tests** - the preload swaps in Argon2id at 1 MiB and one pass (`installCheapPasswordHasher`); `password.test.ts` restores the production parameters to test them

## Common Patterns

### E2E Test Template

```typescript
import { test, expect } from '@playwright/test';

test.describe('Budget Management', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/budgets');
  });

  test('should create a budget', async ({ page }) => {
    await page.click('[data-add-budget]');
    await page.fill('[name="name"]', 'Groceries');
    await page.fill('[name="amount"]', '500000');
    await page.click('[data-submit]');

    await expect
      .poll(async () => {
        return await page.locator('[data-budget-name]').textContent();
      })
      .toBe('Groceries');
  });
});
```

### Unit Test Template

```typescript
import { describe, expect, test, beforeEach } from 'bun:test';

describe('BudgetService', () => {
  let service: BudgetService;

  beforeEach(() => {
    service = new BudgetService();
  });

  test('should create budget', async () => {
    const budget = await service.create({
      name: 'Groceries',
      amount: 500000,
    });

    expect(budget.name).toBe('Groceries');
  });

  test('should throw on invalid amount', async () => {
    expect(() =>
      service.create({
        name: 'Groceries',
        amount: -100,
      })
    ).toThrow('Amount must be positive');
  });
});
```

### Integration Test Template

```typescript
import { describe, expect, test } from 'bun:test';
import { createTestDatabase } from '@/test/helpers';

describe('Budget API', () => {
  test('should create and retrieve budget', async () => {
    const db = await createTestDatabase();

    // Create
    const response = await fetch('http://localhost:4321/api/budgets', {
      method: 'POST',
      body: JSON.stringify({ name: 'Groceries', amount: 500000 }),
    });

    expect(response.status).toBe(201);
    const { budget } = await response.json();

    // Retrieve
    const getResponse = await fetch(`http://localhost:4321/api/budgets/${budget.id}`);
    expect(getResponse.status).toBe(200);

    const retrieved = await getResponse.json();
    expect(retrieved.budget.name).toBe('Groceries');
  });
});
```

## Test Coverage

```bash
# Run all tests
bun run test

# Run specific test file
bun test src/services/budget.test.ts

# Run E2E tests
bun run test:e2e

# Run only the tests that also run on the phone viewport
bun run test:e2e --grep @mobile
```

**Coverage goals:**

- Critical paths: >80%
- Services: >80%
- API endpoints: >70%
- UI components: Best effort (browser/manual validation + unit coverage where practical)

## E2E Helpers & Failures

- ✅ **Use Bun subprocess for E2E helpers needing bun:sqlite** - Playwright runs in Node.js, shell out to Bun for SQLite access
- ❌ **Over-engineer E2E test helpers with production-grade error handling** - YAGNI for test code; keep subprocess helpers simple
- ✅ **Verify E2E failures are pre-existing before investigating** - `git stash` and test on prior code to isolate regressions
- ❌ **Trust `reuseExistingServer: true` E2E results as proof of correctness** - a running dev server masks startup failures
