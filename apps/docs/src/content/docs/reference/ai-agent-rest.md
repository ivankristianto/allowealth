---
title: Connect an AI agent over REST
description: Let a script or AI agent call the Allowealth REST API with an app password.
draft: false
head: []
sidebar:
  label: REST for scripts and agents
  order: 4
audience:
  - developer
  - user
---

To connect Claude or another assistant, start with [Connect an AI agent](/end-users/connect-an-ai-agent/). This page is for plain HTTP requests.

An app password lets a program you run, such as a personal AI agent or a cron job, call the REST API without a browser session. The agent does its own reasoning and sends plain HTTP requests. Nothing extra runs on the server.

App passwords only reach the routes listed below. Everything else answers `403`.

## Create an app password

1. Open **Settings → Apps & API access** and find **App Passwords**
2. Click **Create**, give it a name you will recognize, and pick the access:
   - **Read only** for an agent that only reports
   - **Read and write** for an agent that also adds expenses, adds scheduled items or marks bills paid
   - **Custom** to tick exactly the permissions the agent needs, listed below
3. Pick an expiry and click **Create**
4. Copy the token. It starts with `aw_pat_` and is shown once

To change a token's name or access later, click **Edit** next to it. The token stays the same and the change applies from its next request. See [Profile and Security](/end-users/profile-security/#app-passwords) for revoking and storing tokens.

## Send it with every request

```http
Authorization: Bearer aw_pat_your_token_here
Content-Type: application/json
```

- The token decides who you are. Cookies on the same request are ignored.
- No CSRF header is needed for Bearer requests.
- Responses use the usual envelope: `{ "success": true, "data": ... }` or `{ "success": false, "error": { "message", "code", "details" } }`.

The examples below assume:

```bash
export ALLOWEALTH_URL="https://your-instance.example"
export ALLOWEALTH_TOKEN="aw_pat_your_token_here"
export WORKSPACE_TZ="Asia/Jakarta" # the workspace time zone, see below
```

## Access: presets and custom permissions

Every route and method below needs one permission, named `resource:action`. `HEAD` needs the same one as `GET`, and `/api/openapi.json` and `/api/app-password/self` need none. A token gets its permissions in one of two ways.

**Presets** cover the common cases and keep covering permissions added in later releases, except those marked opt-in below:

| Preset       | Stored as    | Grants                                      |
| ------------ | ------------ | ------------------------------------------- |
| `read`       | `["*:read"]` | Every `:read` permission but `members:read` |
| `read-write` | `["*"]`      | Every permission that is not opt-in         |

**Custom** tokens hold exactly the permissions you pick and nothing added later:

| Permission               | Allows                                                                                                                                     |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `transactions:read`      | List and view transactions and their edit history                                                                                          |
| `transactions:create`    | Record new expenses, income and transfers. A transfer changes both account balances                                                        |
| `transactions:update`    | Change existing transactions                                                                                                               |
| `transactions:delete`    | Delete transactions (including bulk delete)                                                                                                |
| `transactions:attribute` | Opt-in: record new transactions as another member of the same workspace (workspace admin only)                                             |
| `budgets:read`           | View budgets, budget history and category spending trends                                                                                  |
| `budgets:write`          | Opt-in: create and delete monthly budgets                                                                                                  |
| `recurring:read`         | View recurring bills, upcoming occurrences, calendar and stats                                                                             |
| `recurring:write`        | Create and edit recurring bills                                                                                                            |
| `recurring:confirm`      | Confirm a due occurrence, which records its transaction                                                                                    |
| `accounts:read`          | View accounts, balances, balance history and account totals                                                                                |
| `accounts:write`         | Opt-in: create and edit accounts, record balance snapshots, transfer account ownership, and edit holding schedules and receipt links       |
| `categories:read`        | View budget categories and account categories                                                                                              |
| `categories:write`       | Opt-in: create, rename and delete budget categories and create account categories                                                          |
| `settings:read`          | View workspace settings such as currency and time zone                                                                                     |
| `members:read`           | Opt-in: view workspace members, their roles and email addresses                                                                            |
| `forecast:read`          | View the cash flow forecast                                                                                                                |
| `reports:read`           | View expense, income, member and category reports                                                                                          |
| `analytics:read`         | View the monthly summary, net worth breakdown, investment performance, FIRE summary and settings, and the schedule year views and settings |
| `analytics:write`        | Opt-in: change the FIRE settings and the schedule settings                                                                                 |
| `fx:read`                | View stored monthly exchange rates, the latest rate and the 12-month median                                                                |
| `fx:write`               | Opt-in: add, replace and delete monthly exchange rates                                                                                     |
| `funds:read`             | View sinking funds and the safe-to-spend figure                                                                                            |
| `funds:write`            | Opt-in: create, edit and delete sinking funds                                                                                              |

The app password API reports each token's `permissions` as stored and a `preset` of `read`, `read-write` or `custom`. A custom list is still `custom` when it happens to name every permission, because it will not pick up new ones. When creating or editing a token through `POST /api/user/app-passwords` or `PATCH /api/user/app-passwords/{id}`, send either `scope` (a preset) or `permissions` (a non-empty list from the table, no wildcards), never both. Those routes need a browser session; an app password cannot manage app passwords.

## Limits

Permissions say what kind of change a token may make. Optional limits narrow where it may make it. Set them in the token's **Limits** section under **Settings → Apps & API access**, or send `limits` when creating or editing it:

| Limit                     | Stored as                                | Effect                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Only these categories     | `"category_ids": ["cat_...", "cat_..."]` | Creating, editing or deleting a transaction, and creating or editing a recurring bill, must use a listed category, and an edit must also start in one. Confirming an occurrence needs its bill's category and the confirmed category listed. A transfer has no category, so creating, editing or deleting one, or changing a transaction to or from a transfer, is refused |
| Only its own transactions | `"own_transactions_only": true`          | Editing or deleting a transaction works only on transactions this token created: those whose `created_by_token_id` is the token's `id` from `/api/app-password/self`. Transactions entered in the app, by another token, or before this release are refused                                                                                                                |

Limits never narrow reads: the token still sees every account, category, budget, report and bill its permissions allow, so summaries stay complete. Category ids must belong to the workspace when you set them; a category deleted later matches nothing, so it never widens the list. `"limits": {}` removes every limit. Transactions returned by `/api/transactions` carry `created_by_token_id`, the app password that created each one, or `null`. A refused write answers `403` with code `APP_PASSWORD_LIMIT` and the limit in `error.details.limit` (`category` or `own_transactions`). Over MCP the tool returns an error result naming the limit.

## Allowed routes

| Route                                                                                      | Read | Write (needs the matching permission) |
| ------------------------------------------------------------------------------------------ | ---- | ------------------------------------- |
| `/api/openapi.json`                                                                        | GET  |                                       |
| `/api/app-password/self`                                                                   | GET  |                                       |
| `/api/transactions`                                                                        | GET  | POST                                  |
| `/api/transactions/{id}`                                                                   | GET  | PUT, DELETE                           |
| `/api/transactions/{id}/history`                                                           | GET  |                                       |
| `/api/transactions/bulk`                                                                   |      | POST                                  |
| `/api/budget/overview`, `/history`, `/category-trends`                                     | GET  |                                       |
| `/api/budget/category/{id}/remaining`                                                      | GET  |                                       |
| `/api/budgets`                                                                             | GET  | POST                                  |
| `/api/budgets/{id}`                                                                        | GET  | DELETE                                |
| `/api/recurring`                                                                           | GET  | POST                                  |
| `/api/recurring/{id}`                                                                      | GET  | PUT                                   |
| `/api/recurring/occurrences`                                                               | GET  |                                       |
| `/api/recurring/occurrences/{id}/confirm`                                                  |      | POST                                  |
| `/api/recurring/calendar`, `/forecast`, `/stats`                                           | GET  |                                       |
| `/api/recurring/overview` (HTML for the web app, no JSON)                                  | GET  |                                       |
| `/api/accounts`                                                                            | GET  | POST                                  |
| `/api/accounts/{id}`                                                                       | GET  | PUT                                   |
| `/api/accounts/{id}/balance`                                                               |      | POST                                  |
| `/api/accounts/{id}/history`                                                               | GET  |                                       |
| `/api/accounts/{id}/transfer-owner`                                                        |      | PATCH                                 |
| `/api/categories`                                                                          | GET  | POST                                  |
| `/api/categories/{id}`                                                                     | GET  | PUT, DELETE                           |
| `/api/account-categories`                                                                  | GET  | POST                                  |
| `/api/account-categories/{id}`                                                             | GET  |                                       |
| `/api/workspace/settings`                                                                  | GET  |                                       |
| `/api/workspace/members`                                                                   | GET  |                                       |
| `/api/forecast`                                                                            | GET  |                                       |
| `/api/reports`, `/expenses`, `/income`, `/members`, `/category-drilldown`                  | GET  |                                       |
| `/api/reports/fire`, `/monthly-summary`, `/net-worth-breakdown`, `/investment-performance` | GET  |                                       |
| `/api/reports/fire/next-deposit`, `/projection`                                            | GET  |                                       |
| `/api/settings/fire`                                                                       | GET  | PUT                                   |
| `/api/exchange-rates`                                                                      | GET  | POST                                  |
| `/api/exchange-rates/{id}`                                                                 |      | DELETE                                |
| `/api/sinking-funds`                                                                       | GET  | POST                                  |
| `/api/sinking-funds/{id}`                                                                  |      | PUT, DELETE                           |
| `/api/sinking-funds/safe-to-spend`                                                         | GET  |                                       |
| `/api/accounts/{id}/cashflows`                                                             | GET  | POST                                  |
| `/api/accounts/{id}/cashflows/{cashflowId}`                                                |      | DELETE                                |
| `/api/accounts/{id}/schedule`                                                              | GET  | PUT, DELETE                           |
| `/api/accounts/{id}/schedule/overrides/{month}`                                            |      | PUT, DELETE                           |
| `/api/accounts/{id}/schedule/rate-steps`                                                   |      | POST                                  |
| `/api/accounts/{id}/schedule/rate-steps/{stepId}`                                          |      | DELETE                                |
| `/api/schedule`, `/api/schedule/expenses`                                                  | GET  |                                       |
| `/api/schedule/settings`                                                                   | GET  | PUT                                   |
| `/api/schedule/receipts`                                                                   | GET  | POST                                  |
| `/api/schedule/receipts/{transactionId}`                                                   |      | DELETE                                |
| `/api/schedule/payments`                                                                   | GET  | POST                                  |

Some routes return rows from more than one area, so they need a second permission as well. The OpenAPI document lists it under `x-also-requires`:

| Route                                                                          | Needs                                                                                                               |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| `GET /api/schedule`                                                            | `analytics:read` and `accounts:read`                                                                                |
| `GET /api/schedule/expenses`                                                   | `analytics:read` and `recurring:read`                                                                               |
| `GET /api/schedule/receipts`                                                   | `accounts:read` and `transactions:read`                                                                             |
| `POST /api/schedule/receipts`, `DELETE /api/schedule/receipts/{transactionId}` | `accounts:write` and `transactions:update`, within the token's category and own-transactions limits                 |
| `GET /api/schedule/payments`                                                   | `accounts:read`, `transactions:read` and `recurring:read`                                                           |
| `POST /api/schedule/payments`                                                  | `accounts:write`, `accounts:read`, `transactions:read` and `transactions:create`, within the token's category limit |

`POST /api/transactions/bulk` needs `transactions:delete`, and `transactions:update` too when it changes categories or accounts. A token with limits cannot use it.

The other schedule routes need `accounts:read` or `accounts:write` for a holding's terms, and `analytics:read` or `analytics:write` for the schedule settings.

Never reachable with an app password: sign-in and other `/api/auth/*` routes, `/api/admin/*`, `/api/user/*` (including app passwords themselves), `/api/security/*`, installer and onboarding routes, changes to members, workspace invitations, import routes, and changes to workspace settings. `/api/mcp` keeps its own handler, described in [API Overview](/reference/api-overview/).

## Errors

| Status | Code                              | Meaning                                                                             |
| ------ | --------------------------------- | ----------------------------------------------------------------------------------- |
| 401    | `APP_PASSWORD_INVALID`            | Malformed, expired or revoked token, or a Bearer token that is not an app password  |
| 403    | `APP_PASSWORD_ROUTE_NOT_ALLOWED`  | The route or method is not on the list above                                        |
| 403    | `APP_PASSWORD_PERMISSION_MISSING` | The token lacks the permission the route needs, named in `error.details.permission` |
| 403    | `APP_PASSWORD_LIMIT`              | The write breaks one of the token's limits, named in `error.details.limit`          |
| 403    | `WORKSPACE_INACTIVE`              | The workspace was archived                                                          |
| 429    | `RATE_LIMIT_EXCEEDED`             | More than 60 requests in a minute for this token; wait for `Retry-After` seconds    |

Responses from these routes have an `X-Request-Id` header. Give it to whoever runs the server to find the request in the server log.

## Check your own access first

An agent should know what it may do before it tries. Ask the API about the token itself:

```bash
curl -s "$ALLOWEALTH_URL/api/app-password/self" -H "Authorization: Bearer $ALLOWEALTH_TOKEN"
```

```json
{
  "success": true,
  "data": {
    "kind": "app_password",
    "id": "pat_V1StGXR8Z5jdHi6B",
    "name": "Expense logger",
    "preset": "custom",
    "permissions": ["transactions:create", "budgets:read"],
    "limits": { "category_ids": ["cat_V1StGXR8Z5jdHi6B"] },
    "expires_at": "2027-02-12T09:30:00.000Z",
    "created_at": "2026-11-14T09:30:00.000Z",
    "rate_limit": { "limit": 60, "window_seconds": 60 }
  }
}
```

`permissions` is what the token can do right now, with presets expanded, so a `read` token lists every `:read` permission. `limits` is `{}` for a token without limits. `expires_at` is `null` for a token that never expires. The live request count stays in the `X-RateLimit-*` headers. Any valid app password may call this route, even one with no permissions.

A planning agent can stop here: if the task needs `transactions:create` and the list lacks it, ask the user for a token that has it instead of collecting `403`s. Over MCP, the `get_token_info` tool returns the same fields.

## Learn the API

Give the agent the schema next. Fetched with an app password, it lists only the operations that token may call, with their parameters, request bodies, enums and response shapes. Each operation names the permission it needs in `x-required-permission`:

```bash
curl -s "$ALLOWEALTH_URL/api/openapi.json" -H "Authorization: Bearer $ALLOWEALTH_TOKEN"
```

Most writes need IDs. Fetch them once and cache them:

```bash
curl -s "$ALLOWEALTH_URL/api/accounts" -H "Authorization: Bearer $ALLOWEALTH_TOKEN"
curl -s "$ALLOWEALTH_URL/api/categories" -H "Authorization: Bearer $ALLOWEALTH_TOKEN"
curl -s "$ALLOWEALTH_URL/api/workspace/settings" -H "Authorization: Bearer $ALLOWEALTH_TOKEN"
```

## Dates and the workspace time zone

"Today" and "this month" follow the workspace time zone, set under **Settings > General**. It decides the default month, which bills are due or overdue, and the latest date a transaction may carry. Read it from `data.settings.timezone` in `/api/workspace/settings` and send every date (`transaction_date`, `start_date`, `due_before`) as a calendar day in that zone. If the agent runs in another zone, compute today with the workspace zone, for example `TZ="$WORKSPACE_TZ" date +%F`.

## Examples

### 1. Add an expense

Amounts are strings with up to two decimals. `type` is `expense`, `income` or `transfer`.

```bash
curl -s -X POST "$ALLOWEALTH_URL/api/transactions" \
  -H "Authorization: Bearer $ALLOWEALTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "type": "expense",
    "amount": "12.50",
    "currency": "USD",
    "category_id": "CATEGORY_ID",
    "account_id": "ACCOUNT_ID",
    "transaction_date": "2026-11-14",
    "description": "Lunch"
  }'
```

To retry safely when a response is lost, add an `Idempotency-Key` header with a new random value of 16 to 128 letters, digits, hyphens or underscores for each transaction, and send the same value again when you retry. The retry returns the transaction that was already saved. If the content changed, or that transaction has since been edited or deleted, the answer is `409` with code `DUPLICATE_TRANSACTION` and nothing is saved.

### 2. Record a transfer

Send the account the money leaves as `account_id` and the one it reaches as `to_account_id`. Leave out `category_id`. Both accounts must use the same currency.

```bash
curl -s -X POST "$ALLOWEALTH_URL/api/transactions" \
  -H "Authorization: Bearer $ALLOWEALTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "type": "transfer",
    "amount": "150.00",
    "currency": "USD",
    "account_id": "FROM_ACCOUNT_ID",
    "to_account_id": "TO_ACCOUNT_ID",
    "transaction_date": "2026-11-14"
  }'
```

The transfer moves both account balances. `data.balance_updates` says what happened on each side:

```json
{
  "from": {
    "account_id": "FROM_ACCOUNT_ID",
    "moved": true,
    "message": "This transfer changed the balance."
  },
  "to": {
    "account_id": "TO_ACCOUNT_ID",
    "moved": false,
    "message": "Not changed: a balance recorded on or after the transfer date already includes this transfer."
  }
}
```

A side does not move when someone recorded that account's balance, or opened the account, on the transfer's date or later in the workspace time zone. That balance already includes the transfer, so moving it would count the money twice. If it was recorded earlier the same day, before the money moved, send `already_included_in` with the sides that do include the transfer: `[]` moves both, `["from"]` moves only the destination. Ask the user when you do not know. A credit card is recalculated from its opening balance and its transactions.

Deleting the transfer takes back only what it moved. To change its amount or accounts, delete it and create it again, or edit it in the app: `PUT /api/transactions/{id}` refuses those fields on a transfer. Transfers created through this call before it moved balances are not corrected, and deleting one changes no balance except a credit card's.

### 3. Check the budget

`month` is 1 to 12. Both parameters default to the current month.

```bash
curl -s "$ALLOWEALTH_URL/api/budget/overview?year=2026&month=11" \
  -H "Authorization: Bearer $ALLOWEALTH_TOKEN"
```

### 4. Add a scheduled expense or income

`frequency` is `weekly` or `monthly`. Monthly items need `day_of_month`.

```bash
curl -s -X POST "$ALLOWEALTH_URL/api/recurring" \
  -H "Authorization: Bearer $ALLOWEALTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Internet",
    "type": "expense",
    "amount": "40.00",
    "currency": "USD",
    "category_id": "CATEGORY_ID",
    "account_id": "ACCOUNT_ID",
    "frequency": "monthly",
    "day_of_month": 5,
    "start_date": "2026-12-05"
  }'
```

`PUT /api/recurring/{id}` with a new `frequency` or `interval_count` and no new `start_date` counts from the next open payment that is not overdue, or from the last one made when the next is more than six months ahead and follows it. Overdue payments keep their dates, and `start_date` moves to match. Leave `start_date` out, or read the item again before you send it back: an old `start_date` counts as a new start.

### 5. Summarize upcoming bills

`due_within=14d` returns pending items due from today through the next 14 days. The calendar and forecast give the month view and the projected totals.

```bash
curl -s "$ALLOWEALTH_URL/api/recurring/occurrences?status=pending&due_within=14d" \
  -H "Authorization: Bearer $ALLOWEALTH_TOKEN"
curl -s "$ALLOWEALTH_URL/api/recurring/calendar?year=2026&month=11" \
  -H "Authorization: Bearer $ALLOWEALTH_TOKEN"
```

### 6. List unpaid bills and mark one paid

Ask for every pending item due on or before today, across all months, in one call. Pass today's date in the workspace time zone as `due_before`. Always include `status=pending`: without it the endpoint returns confirmed and skipped items too.

```bash
curl -s "$ALLOWEALTH_URL/api/recurring/occurrences?status=pending&due_before=$(TZ="$WORKSPACE_TZ" date +%F)" \
  -H "Authorization: Bearer $ALLOWEALTH_TOKEN"
```

Confirming an occurrence records the payment as a transaction:

```bash
curl -s -X POST "$ALLOWEALTH_URL/api/recurring/occurrences/OCCURRENCE_ID/confirm" \
  -H "Authorization: Bearer $ALLOWEALTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "amount": "40.00",
    "transaction_date": "2026-11-05",
    "category_id": "CATEGORY_ID",
    "account_id": "ACCOUNT_ID"
  }'
```

## Keep it safe

- Give the agent a read-only token unless it needs to write. If it writes, limit it to the categories it works in and to its own transactions
- Set an expiry, and revoke the token when you stop using the agent
- Keep the token in the agent machine's secret store, never in a repository
- **Last used** under **Settings → Apps & API access** shows when the token last made a request
- Every change the token makes appears in **Settings → Security activity** under its name, and **Activity** on the token's row lists only its events. Refused requests (`403 APP_PASSWORD_PERMISSION_MISSING`, `APP_PASSWORD_ROUTE_NOT_ALLOWED` or `APP_PASSWORD_LIMIT`) are recorded there too, each kind at most once, and at most five in all, per token every 10 minutes
