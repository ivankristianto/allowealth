# Allowealth

Personal and family finance app: expenses, budgets, accounts, forecasts and a FIRE plan for one
household, shared by its members. Astro on Bun, one SQLite database, an MCP server for AI clients.

## Features

| Page                 | What it does                                                                   |
| -------------------- | ------------------------------------------------------------------------------ |
| `/dashboard`         | The month at a glance: spending, balances, recent activity                     |
| `/transactions`      | Record, import and export expenses, income and transfers                       |
| `/recurring`         | Recurring bills, income and installments; confirm or skip what is due          |
| `/accounts`          | Accounts and debts, balance history, transfers, month-end snapshots            |
| `/budget`            | Monthly limits per category                                                    |
| `/forecast`          | Cash flow and wealth projection                                                |
| `/schedule`          | Income each bond or deposit should pay this year, next to what it paid         |
| `/schedule/expenses` | Recurring bills and installments laid out by month for the year                |
| `/reports`           | Monthly and yearly expense, income and member reports                          |
| `/reports/fire`      | Savings rate, burn, net worth, runway, FIRE numbers and a projection simulator |
| `/calculators`       | Compound interest, loan and savings calculators                                |
| `/settings`          | Workspace, members, FIRE plan, exchange rates, sinking funds, app passwords    |

Every page reads the same services as the REST API (`openapi.yml`), the `aw` CLI and the MCP
server, so a figure is the same wherever it is read.

## Documentation

- [Docs site source](apps/docs/src/content/docs/): user guides, self-hosting, API and AI agent
  access
- [Architecture decisions](docs/architecture/): one ADR per design decision
- [Database schema](docs/architecture/004-database-schema.md) and its
  [generated table reference](docs/architecture/database-schema.md)
- [FIRE analytics](docs/architecture/016-fire-analytics.md) and the
  [investment schedule](docs/architecture/018-investment-schedule.md)
- [Commands](COMMANDS.md), [MCP server](apps/mcp/README.md), [OpenAPI layout](openapi/README.md),
  [design system](DESIGN.md)

## Quick Start

```bash
# Install dependencies
bun install

# Set up database (migrate + seed with demo data). Refuses if the DB holds non-demo users.
bun run db:reset --yes

# Start development server
bun run dev
```

## Demo Mode

`DEMO_MODE` is an environment flag that turns the app into a safer demo experience.

- Set `DEMO_MODE=true` in `.env` or your deployed runtime environment to enable it.
- Any value other than `"true"` leaves demo mode off.
- When enabled, the app shows a warning banner on every page and disables invite management, profile editing, password changes, two-step verification, and signing out devices.

### Local demo setup

```bash
cp .env.example .env

# Then edit .env and set:
DEMO_MODE=true
```

Start the app with `bun run dev`, then sign in with the seeded demo account:

- **Email:** `demo@example.com`
- **Password:** `demo123456789`

### Reset demo data

Use the `aw demo reset` command to refresh demo data without changing schema:

```bash
# Reset local SQLite demo data
bun run aw demo reset --yes
```

On a public demo where visitors have signed up, add `--force` as well. The wipe guard otherwise refuses a database holding users outside `@example.com`.

## Local Development Setup

### dnsmasq (Custom `.allowealth.local` Hostname)

To use custom local hostnames like `main.allowealth.local`, install and configure dnsmasq. This lets each worktree run on its own named domain instead of a numbered port.

**Why this is needed:** macOS routes all `.local` queries through mDNS/Bonjour, which doesn't know about your custom domains. dnsmasq + a resolver override redirects `*.allowealth.local` to `127.0.0.1` via the system DNS stack.

**1. Install dnsmasq:**

```bash
brew install dnsmasq
```

**2. Configure the wildcard rule:**

```bash
echo "address=/allowealth.local/127.0.0.1" >> /opt/homebrew/etc/dnsmasq.conf
```

**3. Start dnsmasq and enable on login:**

```bash
sudo brew services start dnsmasq
```

**4. Create the macOS resolver override:**

```bash
sudo mkdir -p /etc/resolver
echo "nameserver 127.0.0.1" | sudo tee /etc/resolver/allowealth.local
```

**5. Verify:**

```bash
ping -c 1 main.allowealth.local
# Expected: 64 bytes from 127.0.0.1
```

**6. Set `DEV_HOST` in `.env`:**

```bash
DEV_HOST=main.allowealth.local
PORT=4350
```

---

## New Worktree Initial Setup

For branch-based local development (useful when working on multiple branches simultaneously):

1. **Copy environment file:**

   ```bash
   cp .env.example .env
   ```

2. **Configure host and port:**
   Edit `.env` and set:
   - `DEV_HOST` to `{branch}.allowealth.local` (e.g., `feature-auth.allowealth.local`)
   - `PORT` to an unused port (e.g., `4350`, `4351`, ...)

3. **Run setup script:**
   ```bash
   ./scripts/setup.sh
   ```

**Or use the automated worktree setup:**

```bash
./scripts/setup.sh --worktree
```

This automatically configures `.env` with the branch name (e.g., `feature-auth.allowealth.local`) and finds an available port.

This script will:

- Check Bun version
- Install dependencies
- Reset and seed the database

After setup completes, start the dev server with `bun run dev` and access the app at `http://{branch}.allowealth.local:{port}`.

## Database Seeding

### Demo User Credentials

After seeding, you can log in with:

- **Email:** `demo@example.com`
- **Password:** `demo123456789`

### Seeded Data

The seeder creates sample data with invented names and amounts for an IDR household with a USD
account. Every command that seeds (`bun run db:seed`, `bun run db:reset`, `aw db seed`,
`aw demo reset` and `docker:seed`) seeds 12 months ending today, in the workspace's UTC calendar.
`db:seed`, `aw db seed` and `docker:seed` take `--months=N` to change that.
Before the E2E tests run, [`e2e/tests/global-setup.ts`](e2e/tests/global-setup.ts) reseeds with
`E2E_SEED_MONTHS` from [`e2e/helpers/test-data.ts`](e2e/helpers/test-data.ts), so tests can use the
months before it. The default run adds:

- **2 users** in one workspace: an admin (`demo@example.com`) and a member (`member@example.com`)
- **21 budget categories** (6 income, 15 expense) and monthly budgets
- **About 700 transactions**, including USD income and spending on `DBS - 5521`, quarterly USD to
  IDR exchanges, and credit card bill payments (older statements paid in full; the latest one
  partly paid, or unpaid when the anchor falls within three days after its statement date)
- **23 accounts** with balance history, update reminders, month-end snapshots and one custom
  account category
- **3 time deposits** in the Time Deposit category: one matured 4 days before the anchor (ready to
  roll over or close), one maturing 9 days after it, and one paying monthly interest with received
  payments
- **9 recurring templates**: active, paused, cancelled and an installment plan, with last
  month's Netflix bill left unpaid
- **Investment cashflows** (contributions, a withdrawal and valuations) for cost basis and returns
- **12 monthly USD to IDR exchange rates**, 2 sinking funds and a FIRE plan
- **6 holding schedules** (bonds and time deposits) with a rate change, a hand-edited month and
  receipt links; dividends show as passive income on Schedule

The data is reproducible. Dates follow an anchor date (`--anchor=YYYY-MM-DD`, default today in
UTC) and amounts, days and IDs follow a random seed (`--seed=N`, default 518). The same anchor and
seed always give the same rows, apart from password hashes, in any machine timezone. Hide decimals
stays off unless you pass `--hide-decimals=IDR` (or another currency). Run
`bun run db:seed --help` for every flag.

[`seed-contract.integration.test.ts`](src/db/seed/seed-contract.integration.test.ts) checks that
two runs match and that every feature above has seeded rows. When you add a feature to the
seeder, add its row to `FEATURE_COVERAGE` in that test.

### Seed Commands

```bash
# Wipe the database and seed full demo data
bun run db:seed --yes

# Reset database with full demo data
bun run db:reset --yes

# Empty database (delete every row; keep the schema and migration history)
bun run db:empty --yes

# With NODE_ENV=production, db:empty waits 5 seconds before deleting
NODE_ENV=production bun run db:empty --yes
```

### Troubleshooting

**Issue:** "no such table" error when running `db:seed`

**Solution:** The database tables haven't been created yet. Run `bun run aw db migrate` to create them.

**Issue:** Database becomes corrupted or has invalid data

**Solution:** Restore a backup with `bun run aw db restore`. On a dev database with only demo data, `bun run db:reset --yes` starts fresh.

## Workspace Management

Workspaces provide a shared financial context for families, teams, or groups. Each workspace maintains isolated data including transactions, budgets, assets, and settings. Users belong to one workspace and have a designated role (admin or member).

### Key Concepts

- **Data Isolation:** Each workspace has completely separate financial data
- **Workspace Settings:** Currency and week-start preferences apply to all members
- **Role-Based Access:** Admins have full control, members have limited permissions
- **Cascade Delete:** Deleting a workspace removes all associated data permanently

### CLI Commands

#### Create Workspace

Create a new workspace with custom settings and admin invitation:

```bash
# Basic workspace creation
bun run aw workspace create --name "My Family" --email admin@example.com

# Create with custom settings
bun run aw workspace create --name "Business" --email owner@business.com --currency USD --week-start sunday
```

**Example Output:**

```text
Creating workspace...

✓ Created workspace: My Family (abc123def456)
✓ Set workspace settings (currency: IDR, weekStart: monday)
✓ Created admin invitation for: admin@example.com

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
✅ Workspace created successfully!
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Invitation link:
  http://localhost:4321/signup?token=...
```

**Available Options:**

- `--name, -n` - Workspace name (required)
- `--email, -e` - Admin email address (required, prompts if missing)
- `--currency, -c` - Default currency code (default: IDR)
- `--week-start, -w` - Week start day: `monday` or `sunday` (default: monday)
- `--public-url` - Base URL for the signup link (overrides `PUBLIC_URL` env var)

#### List Workspaces

View all workspaces with their details:

```bash
bun run aw workspace list
```

**Example Output:**

```
Fetching workspaces...

Found 2 workspace(s):

────────────────────────────────────────────────────────────────────────────────

Workspace: My Family
  ID:         abc123def456
  Created:    2026-01-15
  Members:    4
  Settings:
    currency: IDR
    week_start: monday
────────────────────────────────────────────────────────────────────────────────

Workspace: Business
  ID:         xyz789uvw012
  Created:    2026-01-20
  Members:    2
  Settings:
    currency: USD
    week_start: sunday
────────────────────────────────────────────────────────────────────────────────

Total: 2 workspace(s)
```

#### Delete Workspace

Remove a workspace and all associated data:

```bash
# Delete with confirmation prompt
bun run aw workspace delete --id abc123def456

# Force delete without confirmation (use with caution)
bun run aw workspace delete --id abc123def456 --force
```

**Example Output (with confirmation):**

```
Looking up workspace...

Found workspace:
  ID:      abc123def456
  Name:    My Family
  Members: 4

This will permanently delete:
  - Workspace: My Family
  - 4 member(s)
  - All related data (categories, transactions, assets, etc.)

This action cannot be undone.

Type "DELETE" to confirm: DELETE

Deleting workspace...
Workspace deleted successfully!
```

**Warning:** Workspace deletion is irreversible and removes:

- All workspace members
- All categories and payment methods
- All transactions and budget data
- All assets and asset history
- All workspace settings

### Workspace Settings

Each workspace has configurable settings that apply to all members:

- **Currency** - Primary currency for displaying amounts (e.g., IDR, USD, EUR)
- **Week Start** - First day of the week (`monday` or `sunday`) for reports and charts

Settings can be configured during workspace creation or modified via the CLI commands.

### Member Management

**Current Implementation:**

- Members are associated with workspaces at the database level
- Each user has a `workspace_id` and `role` field
- Roles: `admin` (full access) or `member` (limited permissions)

**Future Implementation:**

- UI-based member invitations (admin only)
- Permission controls for different operations
- Member removal and role changes

## MCP Server (AI Assistant Integration)

Allowealth includes an MCP (Model Context Protocol) server that lets AI assistants like Claude Desktop, Claude Code, and other MCP-compatible clients interact with your financial data — log expenses, check budgets, and query transactions via natural language.

### Transport Options

| Transport | Use Case                              | Setup                             |
| --------- | ------------------------------------- | --------------------------------- |
| **stdio** | Local MCP clients on the same machine | Runs as a Bun subprocess          |
| **HTTP**  | Remote access from deployed app       | `POST /api/mcp` with Bearer token |

### Quick Start

```bash
# 1. Seed the MCP OAuth clients
bun run aw db seed-oauth-clients

# 2. Start the app
bun run dev

# 3. In Allowealth, open Security > Connected Apps
#    Click Connect for your MCP client, approve the request,
#    and copy the displayed ALLOWEALTH_ACCESS_TOKEN

# 4. Configure your MCP client (stdio example for Claude Desktop)
# Add to ~/Library/Application Support/Claude/claude_desktop_config.json:
{
  "mcpServers": {
    "allowealth": {
      "command": "bun",
      "args": ["run", "/path/to/allowealth/apps/mcp/src/index.ts"],
      "env": { "ALLOWEALTH_ACCESS_TOKEN": "your_copied_token" }
    }
  }
}
```

For HTTP transport setup and full documentation, see [`apps/mcp/README.md`](apps/mcp/README.md).

## E2E Testing

End-to-end tests use Playwright with a Page Object Model pattern.

### Prerequisites

```bash
# Install Playwright browsers (first time only)
npx playwright install chromium --with-deps
```

### Running E2E Tests

```bash
# Setup E2E environment (creates .env.e2e and seeds test database)
bun run test:e2e:setup

# Run all E2E tests
bun run test:e2e

# Run tests with browser visible
bun run test:e2e:headed

# Run tests in UI mode (interactive debugging)
bun run test:e2e:ui

# Run tests in debug mode (step through)
bun run test:e2e:debug

# View HTML test report
bun run test:e2e:report
```

### E2E Test Structure

```
e2e/
├── playwright.config.ts     # Playwright configuration
├── tests/
│   ├── global-setup.ts      # Database reset and authentication
│   ├── test.fixture.ts      # Custom test fixtures
│   ├── auth.spec.ts         # Login, logout, 2FA login, password reset
│   ├── auth-security.spec.ts # TOTP and Google linking
│   ├── email-change.spec.ts # Email change and verification links
│   ├── money.spec.ts        # Expenses, income, edit/delete, budgets, totals
│   ├── accounts.spec.ts     # Create and rename accounts
│   └── recurring.spec.ts    # Confirm a recurring transaction
├── previous-release/        # Main pages on the last published release, after this branch's migrations
├── pages/                   # Page Object Models
│   ├── BasePage.ts          # Base class with utilities
│   ├── LoginPage.ts
│   ├── DashboardPage.ts
│   └── ... (other page objects)
└── helpers/                 # Test utilities
    ├── api-helpers.ts       # API interaction helpers
    ├── test-data.ts         # Test data generators
    └── assertions.ts        # Custom assertions
```

### Test Credentials

E2E tests use the demo user from the seed data:

- **Email:** `demo@example.com`
- **Password:** `demo123456789`

### Writing New Tests

Tests use custom fixtures that provide pre-initialized page objects:

```typescript
import { test, expect } from './test.fixture';

test('example test', async ({ dashboardPage, transactionsPage }) => {
  await dashboardPage.goto();
  const total = await dashboardPage.getTotalExpenses();
  expect(total).toBeGreaterThan(0);
});
```

### CI/CD

E2E tests run automatically on:

- Pull requests to main branch
- Pushes to main branch
- Manual workflow dispatch

The same workflow runs `bun run test:previous-release`, which opens the main pages on the last published release after this branch's migrations.

See `.github/workflows/e2e-tests.yml` for the full CI configuration.

## Deployment

Allowealth uses separate deployment surfaces in one repo:

- root app: self-hosted Node/Bun server
- `apps/site`: Cloudflare Pages for `allowealth.io`
- `apps/docs`: Cloudflare Pages for docs

The app runs against SQLite. The marketing site and docs site stay static.

### Supported targets

| Platform | Use Case              | Adapter         |
| -------- | --------------------- | --------------- |
| Node/Bun | Production deployment | `@astrojs/node` |

### Production prerequisites

Before deploying to production, create:

1. a host that can run the built Node/Bun server
2. a persistent volume for the SQLite database
3. environment variables for app integrations
4. separate Cloudflare Pages projects for `apps/site` and `apps/docs`

### Production environment

Use production values such as:

```bash
NODE_ENV=production
PUBLIC_URL=https://your-app.example.com
PUBLIC_SITE_URL=https://allowealth.io
SIGNUP_MODE=invite_only
```

`SIGNUP_MODE=invite_only` enforces invitation-only registration. Set `SIGNUP_MODE=public` when you are ready to open signup.

### App deployment

```bash
# Build the standalone server
bun run build

# Apply migrations against the target database
DATABASE_URL=/path/to/data/app.db bun run db:migrate

# Start the server (set secrets in the process environment)
DATABASE_URL=/path/to/data/app.db \
BETTER_AUTH_SECRET=... \
EMAIL_API_KEY=... \
bun run ./dist/server/entry.mjs
```

Docker helpers are available via `bun run docker:start` and `bun run docker:stop`.

Each deployment should have its own `PUBLIC_URL`, database file, and secrets. The app uses `PUBLIC_SITE_URL` for legal and marketing links back to the static site.

### Cloudflare Pages deployment

```bash
# Marketing site
bun install --cwd apps/site
# Configure PUBLIC_APP_URL in Cloudflare Pages to point at your self-hosted app
bun run landing:deploy

# Docs site
bun install --cwd apps/docs
bun run docs:deploy
```

### First deployment checklist

After deploying, complete these steps:

```bash
# 1. Create the first workspace
bun run aw workspace create --name "My Family" --email admin@example.com

# 2. Follow the CLI output to access the workspace

# 3. Log in and finish setup in the app
```

### Important notes

- The seeder is disabled in production by default.
- Use the CLI to create the first workspace and admin access path.
- Never commit `.env` files with real credentials.

## License

Allowealth is released under the [MIT License](LICENSE). The packages it uses keep their own licenses.
