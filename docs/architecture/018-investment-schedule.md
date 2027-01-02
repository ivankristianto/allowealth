# ADR 018: Investment schedule

## Status

Accepted. Built in migrations 0015 and 0016.

## Context

A household that holds bonds and time deposits wants to see, for a calendar year, what each
holding should pay in each month next to what it did pay. It also wants the same year view for
recurring bills and installments. The accounts page shows balances, and the FIRE report (ADR 016)
shows passive income after the fact. Neither shows payments ahead, missed payments or the day a
payment should arrive.

## Decision

### A holding is an account with a 1:1 schedule

A holding stays a row in `accounts`, so its balance, net worth class and history work as
before. Its terms live in a side table keyed by the account id:

```mermaid
erDiagram
  accounts ||--o| account_schedules : "account_id"
  accounts |o--o{ account_schedules : "payout_account_id"
  accounts ||--o{ account_schedule_overrides : "account_id"
  accounts ||--o{ account_rate_steps : "account_id"
  accounts ||--o{ schedule_receipts : "account_id"
  transactions ||--o| schedule_receipts : "transaction_id"
```

| Table                        | Holds                                                                                                                             |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `account_schedules`          | Instrument group, principal, annual rate, frequency, first payment, purchase, maturity and disposal dates, purchase price         |
| `account_rate_steps`         | A new rate from a date, one per account and date                                                                                  |
| `account_schedule_overrides` | A hand-typed amount for one account and month                                                                                     |
| `schedule_receipts`          | "This income transaction is a payment of that holding". `due_month` is set only when the money arrived the month after it was due |

`accounts` gains no columns. Deleting the account cascades to all four tables. A deleted transaction
stops counting: a soft delete hides it from every read, and a hard delete drops its link. Column facts are in [database-schema.md](database-schema.md).

The schedule settings (`schedule_settings` in `workspace_meta`) hold one list: income categories
that count as capital gains. They are set over the API only; there is no screen for them yet.

The Accounts page reads `principal` (face value) and `purchase_price` (what was paid) from the same
row, without a cache, so a change on either page shows on both. Saving a schedule clears the
workspace cache tag. Neither the price nor the account balance is an input to a payment. The
balance stays the value now, the only one of the three numbers in net worth.

### Compute on read

No payment rows are stored. Every request computes the year from the terms, rate steps and
overrides (`src/lib/finance/schedule.ts`, decimal.js, server only):

- Bonds pay equal periods: principal × rate × months ÷ 12.
- Time deposits, anything paid at maturity, and a short last period before an off-cycle maturity
  accrue by actual days over 365.
- A rate step applies from its own date and splits its period by days.
- Each payment is rounded once.

Stored payments would need rewriting after every edit to terms or rates, and could disagree with
the terms. Computing keeps one source. The cost is that the month editor computes the whole year
to render one cell, which is fine at household size.

### One value per cell

```text
cell(holding, month)
  a linked receipt that still counts  -> the receipt total
  else the month is closed            -> 0, flagged "missed" if a payment was expected
  else an override exists             -> the override
  else                                -> the computed amount
```

A month is closed when it is over and lies between the workspace's first and last recorded
transaction. A past month before the first record shows the schedule under "Before records": it
is in the year total but not in "Still expected". The receipt and the schedule are never added
together, so a closed month shows what arrived and an open month shows what is expected.

### One receipt, one holding, one month

`schedule_receipts` is keyed by `transaction_id`, so a transaction pays at most one holding. A
link is refused unless the transaction is income, in a category whose income source type is
passive, not in a capital gain category, and in the holding's currency. That is the same passive
test the FIRE report uses. A receipt must be dated in the month it pays or the month after; a
late one stores `due_month` and counts in the month it was due.

The same test runs again on every read. If a transaction is later recategorised, turned into an
expense or moved to another currency, the link is kept but stops counting, and the cell is
flagged so the user can fix or remove it.

`account_schedules.payout_account_id` names the account the payments land in: an open asset
account in the holding's currency. Closing that account keeps it (re-saving the terms still
works); only a hard delete of the account row clears it. The cell dialog lists
receipts into it first, then, while it is empty, the accounts counted receipts landed in, then
any account of the holding's owner; everything else sits behind "Show more" and can still link.
The form prefills a suggestion from receipt history but stores it only when the person picks it.

### Currency

A holding computes in its own currency. Totals are in the workspace's primary currency:

- a received month converts at that month's stored rate;
- every scheduled or overridden month converts at one assumed rate: the latest stored month-end
  rate for that currency, else the workspace `default_fx_rate` from the FIRE settings.

With a USD holding in an IDR workspace, months not received yet all use the newest stored USD
rate. The response names that rate and the month it came from.

### Estimated payment date

Shown for scheduled payments from the current month on: the day of `first_payment_date` (or of
`maturity_date` when it pays at maturity), else the day of the holding's last counted receipt,
held to the month's last day. With neither, no date is shown.

### Expenses year view

`/schedule/expenses` reads `recurring_templates` of type expense (active, paused and completed)
and projects their due dates over the year with the same date rules as the recurring pages. It
stores nothing of its own.

### Why not reuse recurring templates

Recurring templates do not fit holdings today:

- a template has one fixed amount, weekly or monthly; a coupon depends on principal, rate steps
  and day counts, and runs quarterly, half-yearly, yearly or at maturity;
- confirming an occurrence writes a new transaction, while a coupon usually arrives as a
  transaction that already exists (entered or imported), which the schedule links to;
- a holding already has an account, and its terms belong next to it.

So the schedule does not write recurring templates. No column links a schedule or a receipt to a
recurring template. [ADR 017](017-schedule-recurring-income.md) links them on read instead: the
Recurring page lists the schedule's open payment months, recording one creates the transaction
and its receipt link, and a passive income template that pays into a holding's landing account
is flagged so it can be marked completed.

## Pages, routes and scopes

| Page                  | Shows                                                                                          |
| --------------------- | ---------------------------------------------------------------------------------------------- |
| `/schedule`           | Income per holding: a 12-month grid from the `lg` width, a month at a time on phones           |
| `/schedule/expenses`  | Recurring bills and installments for the year                                                  |
| `/recurring/forecast` | Reads both through `getMonthRange` to compare passive income with recurring expenses (ADR 014) |

Year, owner and amount format are in the URL or a cookie, so the page is server-rendered.
Category rows use the `series-1` to `series-5` colour tokens described in `DESIGN.md`.

With an app password, a route needs every scope whose rows it returns. The allowlist in
`src/lib/app-password-rest-access.ts` adds further permissions per method, and the OpenAPI file
`openapi/paths/schedule.yml` lists them under `x-also-requires`.

| Route                                                                                 | Needs                                                                            |
| ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `GET /api/schedule`                                                                   | `analytics:read` and `accounts:read`                                             |
| `GET /api/schedule/expenses`                                                          | `analytics:read` and `recurring:read`                                            |
| `GET /api/schedule/settings`, `PUT`                                                   | `analytics:read`, `analytics:write`                                              |
| `GET /api/schedule/receipts`                                                          | `accounts:read` and `transactions:read`                                          |
| `POST /api/schedule/receipts`, `DELETE /api/schedule/receipts/{transactionId}`        | `accounts:write` and `transactions:update`                                       |
| `GET /api/accounts/{id}/schedule` (terms, overrides and rate steps)                   | `accounts:read`                                                                  |
| `PUT`, `DELETE` on it, `/overrides/{month}`, `/rate-steps` and `/rate-steps/{stepId}` | `accounts:write`                                                                 |
| `GET /api/schedule/payments` (open payment months, ADR 017)                           | `accounts:read`, `transactions:read` and `recurring:read`                        |
| `POST /api/schedule/payments` (record one)                                            | `accounts:write`, `accounts:read`, `transactions:read` and `transactions:create` |

Receipt writes also obey the token's category and own-transactions limits.
`POST /api/schedule/payments` creates the transaction, so the token's category limit applies to
it too. `/api/schedule/cell` and `/api/schedule/terms` return form HTML and are session only. The MCP
tool `list_accounts` names a bond's face value and price paid; there are no other MCP tools for the
schedule yet.

## Consequences

- Terms, rate changes and links are the only stored facts. Changing a rate step or a category
  changes every affected month on the next read.
- A cell rounds per holding, so a converted year total can differ by one unit from the sum
  converted once.
- Income is recognised by category, so a sale or take-profit category marked passive can be
  linked unless it is listed as a capital gain.
- Migration 0016 only adds the nullable `due_month` column; both migrations only add, so rolling
  back the code leaves the tables unused.

## Related

- [ADR 004](004-database-schema.md): schema design
- [ADR 014](014-recurring-frequency-forecast.md): recurring frequencies
- [ADR 016](016-fire-analytics.md): FX rates and passive income
- [ADR 017](017-schedule-recurring-income.md): scheduled payments on the Recurring page
