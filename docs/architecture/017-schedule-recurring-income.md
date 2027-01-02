# ADR 017: Scheduled holding payments as expected income

Status: accepted on 20 December 2026. Decision: option B, the recurring screens read the
schedule, built in a follow-up to the one-scroll schedule page.

[ADR 018](018-investment-schedule.md) describes the schedule itself: its tables, compute on
read, the one-value cell and the receipt rules. It leaves open whether and how recurring income
and the schedule should link. This ADR answers that question and changes none of ADR 018's
rules: open months come from the same computation, and a recorded payment is an ordinary
receipt link.

A holding's schedule already knows when a bond or deposit pays and
how much. The recurring screens already list what is due and turn a confirmation into a
transaction. This note decides how the two meet without a second source of amounts or a
double count.

## How the data links today

Column facts are in [database-schema.md](database-schema.md).

```
accounts (the holding) ──1:1── account_schedules        terms: principal, rate, frequency, dates,
   │                                                       payout_account_id (where payments land)
   │                     ──1:n── account_schedule_overrides (account_id, month)   hand edits
   │                     ──1:n── account_rate_steps                               rate changes
   │
   └──1:n── schedule_receipts ──n:1── transactions (id, account_id = where the money landed)
            PK transaction_id
            account_id  = the holding
            due_month   = null, or the month it was due when it arrived later

recurring_templates (account_id = where money lands, fixed amount, weekly or monthly × interval)
   └──1:n── recurring_occurrences (template_id, due_date, status, transaction_id unique)
                                    └──1:1── transactions
```

- The holding is the account; its schedule row is keyed by `account_id`.
- A receipt link ties one transaction to one holding and one payment month. The payment month
  is `due_month`, or the month of the transaction date when `due_month` is null.
- The shared key across holding, receipt and any expected payment is therefore
  **(holding `account_id`, payment month)**. It is not unique per receipt: a payment split over
  two transactions has two links with the same key.
- The landing account is `account_schedules.payout_account_id` when it is set (migration 0017,
  see ADR 018). When it is empty, it is the account the holding's last counting receipt landed in.
  Neither is a new key: a recorded payment is still one transaction plus one receipt link.

## Options

**A. The schedule writes recurring templates and occurrences.** One template per holding, with
occurrences carrying schedule amounts. Templates hold one fixed amount and a weekly or monthly
interval, so overrides, rate steps, USD conversion and maturity need new columns, and every
edit to the terms, an override or a rate step has to rewrite pending occurrences. Two copies
of the amount can disagree. Needs a migration (template source, holding id, per-occurrence
amount) and sync code on four write paths.

**B. The recurring screens read the schedule directly (chosen).** Recurring's queue and
calendar list, per holding, the open payment months of the month being viewed that have no
counting receipt yet, next to the template occurrences. The current month also carries last
month while it is unpaid, because a payment dated the month after still counts for it. A later
month is shown but cannot be recorded until its money can have arrived. Each row is computed on read
from `ScheduleService`, so overrides, rate steps, maturity and the USD rate are whatever the
schedule says. Nothing is stored until it is confirmed.

## Confirming (option B)

`POST /api/schedule/payments` with holding, month, amount, date, landing account and category:

1. Check that the month is still open and recordable, the date falls in the month or the one
   after, the landing account is open, not a debt account and in the holding's currency, and the
   category is passive income that is not a capital gain one.
2. `transactionService.prepareCreate` runs every check `create` runs (validation, the token's
   category limit, the account) and returns the rows to write. Nothing is written yet.
3. In one `runTransaction`: check again that no counting receipt holds (holding, month), so two
   submits that both passed step 1 record the month once; insert the transaction and its audit
   row (`insertPrepared`); insert the `schedule_receipts` row, with `due_month` set when the date
   falls in the next month. Any failure rolls all of it back, so no compensating delete is needed.
   Balances are computed from transactions on read, so there is no stored balance to update.
4. Invalidate the workspace cache after the commit.

`GET /api/schedule/payments` returns the open months from last month to next month as JSON. App passwords need `accounts:read`, `transactions:read` and `recurring:read` to list,
and `accounts:write`, `accounts:read`, `transactions:read` and `transactions:create` to record.

The form prefills the expected amount, the estimated date, the landing account and the
category of the last counting receipt. The landing account list leaves out debt accounts and is
grouped like the holding's "Pays into" list (`groupPayoutAccounts`). The landing account is the
stored payout account; only
when that is empty does the form fall back to the account the last counting receipt landed in. A
closed account is never prefilled, and a closed stored account does not fall back to the learned
one: the person picks an open account. The same action can sit in the schedule's cell dialog for an open
month, so both screens record a payment the same way.

## Behaviour

- **Overrides and rate steps:** the expected amount is the override, else the computed amount.
  An override of zero means no payment that month, so no row.
- **USD holdings:** the row and the transaction are in USD at the schedule's amount. The
  converted figure is for reference only: last month uses its own stored month-end rate (the
  usual carry-forward of ADR 016 applies), this month and next month use the latest stored
  rate.
- **Maturity:** the last coupon is offered as income. Principal returned is not income; the row
  says it comes back as a transfer, and it is never added to the amount.
- **Disposed holdings and closed accounts:** no rows once `disposed_on` has passed, and none
  after maturity. A closed holding account shows only its maturity month. A closed landing
  account, stored or learned, is not prefilled; the person picks an open one.
- **Existing manual templates:** an active income template whose account is a holding's landing
  account (stored payout account, else learned) and whose category is passive would describe the same money. The queue flags it
  with an option to end the template (`POST /api/recurring/:id/complete`, status `completed`),
  never deleting it or its confirmed occurrences; only its pending occurrences after today go.
- **Counted once:** a confirmed payment is one transaction with one receipt link. The schedule
  shows it as received, its "other passive income" rows already exclude linked transactions,
  and the FIRE report counts passive income from transactions only. A late payment counts once
  but not in the same month everywhere: the schedule puts it in the month it was due
  (`due_month`), while the FIRE report and the monthly summary use the transaction date. A
  December coupon recorded on 5 January is in December on the schedule and in January in the
  reports, so across a year end the two yearly totals differ by that payment. The recurring forecast's
  template rows read templates only; its passive income coverage reads the schedule's computed
  cells through `getMonthRange` and counts no income template, so a scheduled payment never adds
  to it twice.

## Migration

None of its own. Option B reads the nullable `account_schedules.payout_account_id` that
migration 0017 added with the schedule's "Pays into" field (ADR 018), so a person can set the
landing account before the first receipt.

## What was built

`ScheduleService.listOpenPayments` (computed from `computePayments`, overrides and counting
receipts in the window), `ScheduleService.recordPayment` and `paymentFormChoices`,
`RecurringTemplateService.complete`, the routes above with OpenAPI, a Recurring section (since folded into the queue) and
the same form in the schedule's cell dialog. Unit tests cover overrides, rate steps, USD,
maturity, disposal, late payments, the single-transaction rollback (a failed transaction, audit
or link insert leaves no row), two submits racing past the open check, and the double count;
one e2e flow records a
payment on Recurring and reads it as received on the schedule.

Later, Recurring's Templates view (Income tab, the one it opens on) also shows one read-only row per holding
with a payment ahead: its first open month from last month on, from
`ScheduleService.listNextHoldingPayments` (the same computation as the open payments, over a
window that runs to the latest maturity, first payment or hand edit any schedule names, from one
to fifty years out, and stops at each holding's first open month). The rows come before the
templates, page and search with them, and link to the schedule page.

Later still, the separate Scheduled income section went away and its rows joined the queue and
calendar. `ScheduleService.listMonthPayments` returns the open payments of the viewed month (the
same computation, over that month alone, plus last month when the viewed month is the current
one). Only last month and the current month are recordable, the months `recordPayment` accepts;
an older unpaid month shows as overdue with a link to the schedule. In the queue a payment sorts
by its expected date with the occurrences, says it comes from the schedule, counts as overdue,
due today or scheduled like an occurrence, follows the Income filter, and has Record where an
occurrence has Confirm. Payments in later months show as upcoming with no Record, and a
current-month payment whose expected day has passed reads "Not in yet". The calendar puts each
on its expected day; a payment with no expected day is listed above the grid. Record opens the
same dialog and posts to `POST /api/schedule/payments`; the page then reloads its regions, and
the month drops out once its receipt counts. The month totals add the viewed month's
payments to Income in their own currency, with a hint counting them; last month's carried
payment stays out of this month's totals. The
duplicate template warning has its own island region under the month totals, so it shows in the
Queue and Calendar views and stays out of the totals' live region. It is a closed `<details>` whose
summary counts the incomes; a reload keeps it open once opened.

Later again, a received month stays visible. `listMonthPayments` also returns `received`: per
holding and payment month, the counting receipts summed and dated by the latest one. That is the
viewed month's payments, plus last month's whose latest receipt arrived in the viewed month, so
a late payment shows on the day it arrived as well as under the month it paid. The calendar
shows them as confirmed on that day (a late one names its month), or above the grid, dated, when
the money came after the viewed month. The queue leaves them out, the way it leaves out a
confirmed occurrence: it lists only what is still to act on, so a received payment, late or
not, is not in its rows, its counts or its Income and Expenses filters. The month totals
count it as received income: they cover every recurring item and holding payment due in the
viewed month, split into received or paid and still pending, leave skipped occurrences and
credit card bills out (the card's purchases are already expenses), and keep each currency apart.
Recording one twice is still refused by `recordPayment`. On the schedule page each month
carries `receipts` (`all`, `some`, `none`), so an open month whose payments have all arrived is
labelled Received (Partly received while some are still to come), and a received cell carries
`received_date`, which the current month's column shows where an estimate would be.

## Related

- [ADR 014](014-recurring-frequency-forecast.md): recurring frequencies and the forecast
- [ADR 016](016-fire-analytics.md): FX rates and passive income in the FIRE report
- [ADR 018](018-investment-schedule.md): the investment schedule
