# ADR 016: FX rates, analytics and FIRE core

How monthly exchange rates, cash-flow classification, net worth, cost basis and the FIRE
summary are computed. REST routes, MCP tools and pages all call the same services and return
what the services return.

## Where things live

| What                                               | Path                                       |
| -------------------------------------------------- | ------------------------------------------ |
| Request and response contract (valibot + types)    | `src/lib/contracts/fire-analytics.ts`      |
| Pure decimal.js math (no database)                 | `src/lib/finance/`                         |
| Exchange rates and currency conversion             | `src/services/exchange-rate.service.ts`    |
| FIRE settings                                      | `src/services/fire-settings.service.ts`    |
| Monthly summary, net worth breakdown, FIRE summary | `src/services/analytics.service.ts`        |
| Sinking funds and Safe-to-Spend                    | `src/services/sinking-fund.service.ts`     |
| Contribution ledger, cost basis and XIRR           | `src/services/account-cashflow.service.ts` |

The contract file has no server imports, so client scripts can import its types and schemas.
`src/lib/finance/` imports decimal.js and must stay out of client bundles.

## Decimals

- Money, rates and percentages are decimal.js values while computed and plain decimal strings
  once stored or serialized. No JSON numbers, no exponent notation.
- Intermediate results keep 34 significant digits. Rounding happens once, on output, half up.
- Stored transaction and balance amounts keep their 2 decimal places and are never rewritten.
- Derived amounts round to the currency's reporting precision: whole units for IDR, JPY and
  KRW, 2 decimals for every other currency. `CURRENCY_META` still allows 2 decimals for stored
  IDR amounts, so a native IDR total can carry cents while a converted one never does.
- FX rates have up to 6 decimals, percentages 2, XIRR percentages 4.
- SQL sums use integer cents (`sumExactMoneyCents`) and are divided once in decimal.js.
- Monthly rows are rounded first and totals are the sum of the rounded rows, so a table of the
  rows adds up to the totals.

## Wire format

- REST wraps every response in `{ success: true, data }`. MCP tools return the same `data`
  object as their JSON result.
- Money, rates and percentages are decimal strings, never JSON numbers. A client may turn one
  into a number to place a mark on a chart, never to compute with it.
- Converted amounts are in the workspace's primary currency (`currency` on each response).
- A null amount or percentage means "not computable", for example a savings rate with no income.
- Dates are `YYYY-MM-DD` and months `YYYY-MM`, both in the workspace calendar.

## Exchange rates

`exchange_rates` holds one rate per workspace, currency pair and month. A rate is quote units
per 1 base unit: USD to IDR at 16250 means 1 USD is 16250 IDR.

Rate for a month, in order:

1. the stored rate of that month (`spot`);
2. the closest earlier stored month (`previous_month`);
3. the closest later stored month (`next_month`);
4. the workspace `default_fx_rate` (`default`), which is primary-currency units per 1 unit of
   the secondary currency and applies to that pair only. It takes up to 18 decimals, because a
   strong primary currency prices the other in millionths (USD per IDR is about
   0.0000630909912327);
5. nothing. The currency is listed in `missing_fx` and its amounts are left out of converted
   totals. `ExchangeRateService.convert` throws a 404 instead.

A pair stored only in the other direction is converted by dividing by the stored rate, at full
precision; a reciprocal is never rounded and then multiplied. Where a response reports the rate
it applied, a rate below 1 carries 12 significant digits (`0.0000630909912327`, not
`0.000063`), so a reader who multiplies by it lands on the same amount. The latest spot rate is the
newest stored month at or before the current workspace month. The 12-month median uses the
stored months in the window and does not fill gaps.

Historical cash flow converts at its own month's rate. Balances convert at the latest spot rate.

## Cash-flow semantics

- Transfers are `transactions.type = 'transfer'` with `account_id` as the source and
  `to_account_id` as the destination. This shape predates this work and is unchanged. The
  analytics queries select income and expense rows only, so a transfer can never count as
  either.
- `budget_categories.intent` decides how a category counts:

  | Intent             | Expense                                           | Income           |
  | ------------------ | ------------------------------------------------- | ---------------- |
  | `consumption`      | In net burn, tagged flexible                      | Counts as income |
  | `fixed_obligation` | In net burn, tagged fixed                         | Counts as income |
  | `pass_through`     | In gross expense, out of net burn                 | Not income       |
  | `forced_savings`   | In gross expense, out of net burn, so it is saved | Counts as income |

- `net_burn = gross_expense - pass_through - forced_savings`
- `savings_rate_pct = (income - net_burn) / income * 100`, null when income is zero.
- Passive income is income in categories with `income_source_type = 'passive'`.
- An expense without a category counts as consumption.
- Averages (monthly burn, annual surplus, category averages, and so runway and the FIRE
  numbers) divide by `months_averaged`: the months from the first month in the range that has
  an income or expense record through the end of the range. Months before the first record are
  not months of zero spending, so they are left out. A quiet month after it is real and counts.
  A range with no records has `months_averaged: 0` and a burn of 0 with null runway. The
  response also gives `first_active_month`, and the page prints "Average of 5 months, from
  July 2026" under the burn figure.
- Parts shown beside a total add up to it. Asset class amounts and converted currency amounts
  are rounded so they sum to `total_assets` (`moneyStringsSummingTo`: the largest part takes the
  rounding difference, and a gap wider than rounding is left to show). The report's fixed and
  flexible subtotals are rounded once from range totals and sum to `true_monthly_burn`.
- `investable_contribution` is `annual_surplus` less a year of forced savings, rounded once.
  The simulator adds it to the portfolio each year.
- `by_currency` on a monthly row holds native totals before conversion. Its `income` leaves out
  pass-through income, as the headline `income` does, so the native rows add up to it.

## Net worth

Asset class comes from `accounts.type`: cash, bank account, e-wallet and time deposit are `cash`, credit card
and loan are debt, every other type is its own class. Investable net worth is bond, mutual
fund, stock and gold. Only active, non-deleted accounts count. An account is stale when its
`last_updated` is more than 30 days before the workspace's today. Both days are read in the
workspace time zone: an update at 01:00 in Jakarta belongs to that day, not to the UTC day
before it.

Existing accounts of type `other` are not reclassified by the migration. A user moves one to
`gold`, `insurance_cash_value` or `retirement` by editing the account, or from the FIRE
report's classification check.

`POST /api/accounts` and `PUT /api/accounts/:id` take `categoryId` and `type` together. One of
those three types is stored and the category is kept, when the category is an asset category
with no type of its own: a custom one, Other, or Commodities & Precious Metals. On any other
category the request fails with 400 `ACCOUNT_TYPE_CATEGORY_MISMATCH`, because `account_class`
and the asset or debt split would contradict the category. A later edit that sends only
`categoryId` keeps the explicit type while the category still has no type of its own, and
replaces it when the account moves to a category that has one. `type: "other"` clears an
explicit type in one request, with the `categoryId` or alone, and leaves the account in its
category. Any other `type` sent with a `categoryId` is ignored. The account form sends `other`
for its "From category" choice, so what the form shows is what gets stored. The rule lives in
`resolveAccountTypeForCategory` (`src/lib/constants/account-categories.ts`).

## Installments

Progress is computed, not stored, and it goes by date. An occurrence due on or before the
workspace's today has elapsed whether or not anyone confirmed it, so history loaded by a
backfill counts down like history entered by hand. Payments confirmed ahead of their due date
count as well.

- `used = max(occurrences due by today, confirmed + skipped)`, capped at the schedule
- `completed = starting_occurrence_number - 1 + used - skipped`
- `remaining = scheduled - used`
- the end date is the due date of the last scheduled occurrence

`total_occurrences` is capped at 1200 for new and edited templates (a hundred years of monthly
payments). A row stored before the cap can hold any number: the schedule is cut at year 9999, so
the end date is always a `YYYY-MM-DD` date, and a roll-off whose end date is not one is left
out of the list and never reaches the projection.

Completed, skipped and remaining add up to the total. A template `end_date` before the last due
date cuts the schedule short. An installment with nothing remaining is not listed, so every
listed one ends after today.

`counts_toward_burn` is false for an installment in a pass-through or forced-savings category:
it was never in net burn, so its end frees nothing. `installment_totals` sums the listed rows on
each side (`in_burn` with its `freed_annual_burn`, `outside_burn` without one), from the rounded
row amounts, so each total matches its rows. A row with no exchange rate is counted in
`unconverted` and left out of the sums. The report lists the two groups apart, each under its
own total, so a reimbursed installment never reads as household spending.

## Cost basis and XIRR

Flows into an investment account come from its opening balance (dated at the first history
entry), transfer transactions in and out, and `account_cashflows` rows for anything no transfer
recorded. Recording the same flow both as a transfer and as a ledger row counts it twice.
`POST /api/accounts/:id/cashflows` refuses the common case with 409: a contribution or
withdrawal that repeats a transfer of the same amount, day and direction on that account. A
transfer on another day or for another amount is not detected, and neither is a transfer added
after the ledger row. The ledger has no link to a transaction; adding one is the real fix. The
current value is the account balance, or a `valuation` row dated after the balance was last
updated.

XIRR is actual/365, solved with Newton's method and a bisection fallback between -99.9999% and
1000%. It reports a status instead of a number when there are no cashflows, fewer than two
dated cashflows, no sign change, or no root in that range.

An account with no transfer in or out and no contribution or withdrawal row has
`flows_recorded: false`. Its balance updates mix new money with growth, so its opening balance
is reported as the cost basis while `unrealized_gain`, its percentage and `xirr_pct` are null
with `xirr_status: flows_not_recorded` (`no_cashflows` when it holds nothing at all). An asset
class row counts such accounts, empty ones aside, in `accounts_without_flows`, and while any is
present its gain and XIRR are null too. Accounts created before the cashflow ledger existed are
all in this state until a transfer or ledger row is recorded, which is why the existing data
needs no migration. One recorded flow is enough to compute an XIRR, so a top-up made earlier
through a balance update, and never recorded, still counts as growth.

`getNetWorthBreakdown` and `getFireSummary` take `{ investmentPerformance: false }` for callers
that never read it (the simulator, passive coverage, and the report's own breakdown call), so
those skip the transfer and ledger reads.

Account detail (`AccountReturns`) shows one account's row for every account of class
`non_liquid`. The FIRE report (`FireInvestmentReturns`) shows the asset class rows, which
`get_fire_summary` and `get_net_worth_breakdown` also return as `investment_performance`. The
display strings come from `src/lib/fire/investment-performance.ts`.

## Sinking funds

A fund reserves `monthly_allocation` for each month since `start_month`, minus expenses in its
linked category since then, kept between zero and `target_amount`. Safe-to-Spend is liquid
cash (cash, bank and e-wallet accounts) minus what active funds reserve.

## FIRE settings

Stored as one validated JSON value in `workspace_meta` under `fire_settings`. It is a single
small record per workspace that is only read whole, which is what the meta store already does
for workspace settings, and it needs no table or migration.

`target_mix` in that record is the target share of stocks, bonds, mutual funds and gold in whole
percentages that add up to 100, or null until the workspace sets one.

## REST routes and MCP tools

Routes are thin: `getWorkspaceUser`, the contract's valibot schema, one service call, the
`{ success, data }` envelope. Query strings go through `validateQuery` and errors through
`routeErrorResponse` (both in `src/lib/api-utils.ts`). A validation error names its field in
`error.details[].path`, whether the body schema found it or a service found it on a merged
record (a cautious rate above the stored withdrawal rate, for example).

| Method and path                                  | Service call                            | App password permission |
| ------------------------------------------------ | --------------------------------------- | ----------------------- |
| `GET /api/exchange-rates`                        | `exchangeRateService.list`              | `fx:read`               |
| `POST /api/exchange-rates`                       | `exchangeRateService.upsertMany`        | `fx:write`              |
| `DELETE /api/exchange-rates/:id`                 | `exchangeRateService.delete`            | `fx:write`              |
| `GET /api/reports/fire`                          | `analyticsService.getFireSummary`       | `analytics:read`        |
| `GET /api/reports/fire/projection`               | `analyticsService.getFireProjection`    | `analytics:read`        |
| `GET /api/reports/fire/next-deposit`             | `analyticsService.getNextDeposit`       | `analytics:read`        |
| `GET /api/reports/monthly-summary`               | `analyticsService.getMonthlySummary`    | `analytics:read`        |
| `GET /api/reports/net-worth-breakdown`           | `analyticsService.getNetWorthBreakdown` | `analytics:read`        |
| `GET /api/reports/investment-performance`        | `accountCashflowService.getPerformance` | `analytics:read`        |
| `GET /api/settings/fire`                         | `fireSettingsService.get`               | `analytics:read`        |
| `PUT /api/settings/fire`                         | `fireSettingsService.update`            | `analytics:write`       |
| `GET /api/sinking-funds`                         | `sinkingFundService.list`               | `funds:read`            |
| `POST /api/sinking-funds`                        | `sinkingFundService.create`             | `funds:write`           |
| `PUT /api/sinking-funds/:id`                     | `sinkingFundService.update`             | `funds:write`           |
| `DELETE /api/sinking-funds/:id`                  | `sinkingFundService.delete`             | `funds:write`           |
| `GET /api/sinking-funds/safe-to-spend`           | `sinkingFundService.getSafeToSpend`     | `funds:read`            |
| `GET /api/accounts/:id/cashflows`                | `accountCashflowService.list`           | `accounts:read`         |
| `POST /api/accounts/:id/cashflows`               | `accountCashflowService.create`         | `accounts:write`        |
| `DELETE /api/accounts/:id/cashflows/:cashflowId` | `accountCashflowService.delete`         | `accounts:write`        |

With a session, every workspace admin and member may call all of them, the same as workspace
preferences, budget categories and account edits. Super admins have no workspace and get 401.
The four write permissions are opt-in, so neither app password preset holds them.

Rows that name an account and its balance need `accounts:read` as well as `analytics:read`
when the caller is an app password or an MCP token: `stale_accounts` in the net worth breakdown
and `accounts` in investment performance. Without it the totals come back complete, the rows
come back empty, and `account_rows_withheld` is true. A signed-in session always gets the rows.
Installment roll-offs name recurring templates, not accounts, and are not withheld, and neither
are the asset class rows in `investment_performance`.

MCP tools `get_fire_summary`, `get_monthly_summary`, `get_net_worth_breakdown` (all
`analytics:read`) and `list_exchange_rates` (`fx:read`) parse their arguments with the same
contract schemas and return the service result as JSON, so a tool and its REST route give the
same object. There is no MCP tool that writes exchange rates: an upsert overwrites, and MCP
tools only add records (ADR 010).

## Report page and settings

| What                                                | Path                                                           |
| --------------------------------------------------- | -------------------------------------------------------------- |
| FIRE report                                         | `src/pages/reports/fire/index.astro`                           |
| Its panels and client scripts                       | `src/components/organisms/fire/`                               |
| Range, formatting, view model, readout text, CSV    | `src/lib/fire/`                                                |
| FIRE plan, exchange rates, sinking funds (settings) | `src/pages/settings/{fire,exchange-rates,sinking-funds}.astro` |

The report page calls the services directly and renders once on the server. A range change is
a link or a GET form, so it is an ordinary page load through the client router: one data path
for every width and the navigation cue while it loads. Only the next deposit card refreshes in place.
Settings forms post JSON to the REST routes and then reload the page, so what is shown is what
was stored.

The range is whole months. `?months=3|6|12|24` ends with the last full month, because averages
divide by the months a range touches. `?start=YYYY-MM&end=YYYY-MM` is a custom range and may
include the current month. A range the URL got wrong falls back to 12 months with a notice.

The report is always in the workspace's primary currency. The header's currency switch is not
shown on this page and a `currency` query parameter is ignored; a line under the range control
names the currency.

### Classification check

A collapsible check above the headline figures lists what may be counted wrong. It is rendered
only when something is listed (`src/lib/fire/classification-check.ts`):

- an active expense category with spend in the range, still `consumption`, whose name has a
  word that usually means the money comes back (reimburse, pass-through, on behalf, paid back,
  titipan, talangan, business, office or work expenses), or that is 20% or more of gross
  expense. A deleted category with spend in the range is left out: it cannot be edited;
- an active account of type `other` whose category takes an explicit type (see Net worth).

A list longer than four rows shows three and a "Show N more" button (`aria-expanded`, with the
folded rows after it in tab order); a save whose next focus target is folded unfolds it first.
Each row puts its choice and Save on one line with a screen-reader label, and the choices are
short enough for that line on a phone (`src/lib/fire/classification-labels.ts`).

Each row is a small form: the category's intent, or the account's type (`gold`,
`insurance_cash_value`, `retirement`, or `other`). Saving a new classification sends
`PUT /api/categories/:id` with `{ intent }` or `PUT /api/accounts/:id` with `{ type }`, the same
routes, session checks and CSRF header as the category and account forms. Saving the current
one ("keep as is") sends `{ keep_classification: "<key>" }` to `PUT /api/settings/fire`. A
review key names the row and the classification kept (`category:<id>:consumption`,
`account:<id>:other`), and a kept row is not listed while it keeps that classification.

- The service adds the key only after checking the row still holds that classification, and
  answers 409 when it does not, so a stale tab cannot store a review for a state nobody saw.
- The same write prunes keys of deleted accounts and of rows whose classification changed. A
  deleted (inactive) category or a closed account keeps its key, since both can be restored, and
  that key still counts toward the cap of 60: the whole record shares one 4096-byte
  workspace_meta value.
- `CategoryService.update` and `AccountService.update` drop the key when an intent or type
  moves away from it, whatever made the change, so a row that later returns is listed again.
  A failed drop is logged and leaves the saved change in place.
- Every read-modify-write of the record (plan save, keep, drop) runs through one
  per-workspace queue in `FireSettingsService`. The app is one Bun process on SQLite, so this
  keeps two tabs or members from overwriting each other. A second process writing the record
  (the `aw` CLI, say) is not covered.
- The client never sends the list, and the check allows one save at a time.

`classification_reviewed` holds category and account ids, so it reaches anyone who can read the FIRE
settings or the summary's `settings`, app passwords without `accounts:read` included. They are ids
only, with no names or balances.

None of these routes writes an audit log entry, here or from the other forms. After a save the page
soft-reloads like the settings forms, opens the check again, restores the scroll position and moves
focus to the nearest row still listed (the saved row usually leaves the list, so the next one, else
the one before), or to the check's summary when none is left. A polite status under the headline
figures then names the change and gives annualized burn, invested plus gold and the primary FIRE
number, each with its value before the save when it moved. Both values are the server's own
formatted figures, so the browser computes nothing.

### Simulator

`src/lib/finance/fire-projection.ts` projects the investable portfolio in today's money. It is
decimal.js and server only. The page runs it for the first paint, so the chart is never empty,
and `GET /api/reports/fire/projection` runs it again when a control moves. The browser holds no
money math: `FireSimulator.client.ts` sends the control values, formats the decimal strings it
gets back (`src/lib/fire/simulator-readout.ts`) and draws them. The table rows are
server-rendered and only their text changes.

- The return slider and the trim field wait 150 ms after the last change before asking. The
  two switches ask at once. The target slider asks nothing: it picks a row of the projection
  already loaded.
- A newer request aborts the one in flight. While one is pending the result area is
  `aria-busy` and dimmed, with the earlier chart and table still shown.
- A failed request leaves the earlier figures in place, says so in plain words (never the
  server's text), and offers a retry.
- Below `lg` the projected figure, the busy mark and the error sit in a block pinned under the
  app header, so they stay on screen while a control further down the page is used.
- One polite live region announces the settled figure. The slider outputs are not live.

The model:

- Year 0 is today's investable net worth (bond, mutual fund, stock, gold), plus the cash above
  the emergency fund when "Deploy excess cash" is on.
- Year k is `previous * (1 + real return) + savings`, never below zero. Savings are the range's
  annual surplus, less forced savings, plus the annual trim.
- Forced savings count as saved in the savings rate and the surplus, but they land in accounts
  the projected portfolio does not hold (a pension, say, is `retirement`, which is not
  investable). Adding them to the portfolio every year would overstate it, so the projection
  leaves them out. The retirement balance itself is in net worth, not in the projection.
- A trim is clamped to `0..annual burn`. It lowers burn and raises savings by the same amount.
- With "Redirect ending installments" on, an installment adds its monthly amount for each month
  after its last payment, and burn drops by twelve of them from the year its payments stop.
  With it off the freed cash is assumed spent, so nothing changes.
- Targets are `burn / withdrawal rate` for the two rates in the FIRE plan (25x at 4%, 28.6x at
  3.5%), recomputed each year from that year's burn.
- Amounts keep 34 significant digits between years and are rounded half up to the currency's
  reporting precision on output. "Reaches the target" and the gap to the target both use the
  rounded figures, so they agree with the table.

Without a birth year, or when the age is past the 45 to 60 slider, the target is a number of
years and rows are labelled by calendar year.

### Compare your options

`src/lib/finance/fire-options.ts` sets three options on the rows of the simulator's own
projection, and the same response carries both (`comparison`). One request updates both cards,
so they always use the same return, excess cash, ending installments and trim.

- Keep saving is the simulator's "reaches the target" year for the chosen withdrawal rate.
- Stop saving early (Coast FIRE) is the first year `k`, up to the stop-work year `T`, where
  `portfolio(k) * (1 + real return)^(T - k)` covers the target of year `T`. Nothing is added
  after `k`: no surplus, trim or ended installment.
- Go part-time (Barista FIRE) is the first year where the portfolio covers
  `(burn - part-time income) / withdrawal rate`. After it the portfolio grows and pays that
  year's spending above the income. Income above spending is not invested.
- An ended installment lowers the burn, and so the amount needed, only with "Redirect ending
  installments" on, as in the simulator.
- "Stop work by", the part-time income and the withdrawal rate are not stored.

The FIRE plan stores only what the simulator can use: a real return from 4 to 8, a target age
from 45 to 60, and a cautious withdrawal rate no higher than the withdrawal rate. The schema
refuses anything else, and the settings form says so on the field (`aria-invalid` plus the
message in `aria-describedby`), with the same rules in `src/lib/fire/form-rules.ts`.

### Next deposit

The card splits a deposit across the four investable classes toward `target_mix`, without selling.
The math is in `src/lib/finance/next-deposit.ts`, server only. With `T` the balance of the four
classes, `c` the deposit, and `t` and `b` a class's target share and balance:

- `need = max(0, t * (T + c) - b)`, and a class gets `c * need / sum of needs`.
- Parts are rounded to a power of ten near 1% of the deposit, never below the currency's smallest
  unit. The class with the largest need takes the remainder, so the parts add up to the deposit.
- Cash, insurance cash value, retirement, crypto, other and debt are outside `T`, so the shares
  differ from the allocation panel. An account without an exchange rate is left out and named by
  currency; balances past the stale threshold are counted and the card says how many.

The deposit starts from the Forecast page's saved monthly top-up and is not stored. Typing reloads
the `split` region from `GET /api/reports/fire/next-deposit` and saving the targets reloads the
whole `deposit` region, both through one island group (`FireNextDeposit.client.ts`).

### Charts and their tables

Each chart canvas has one data table. Collapsed it is `sr-only`, so screen readers always have
it; the button above it opens the same table on screen
(`src/components/organisms/fire/table-disclosure.client.ts`). Opened, a table is compact, uses
short month labels, pins its first column and puts the columns people open it for first (net
burn and savings rate; the portfolio). At 1280px both tables fit. On a phone what does not fit
scrolls sideways under the app's scroll cue. Chart axes carry their unit in words above the
chart ("IDR · millions"). Categories and allocation are HTML bars with their figures beside
them, not canvases, in ink and accent tints: status colours keep their meaning.

## Related

- [ADR 004](004-database-schema.md) and the generated [schema reference](database-schema.md)
  cover `exchange_rates`, `sinking_funds`, `account_cashflows` and `budget_categories.intent`.
- [ADR 018](018-investment-schedule.md): the investment schedule reuses the passive income test,
  the FX converter and `default_fx_rate` from this ADR.
