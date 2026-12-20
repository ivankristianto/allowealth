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
accounts (the holding) ──1:1── account_schedules        terms: principal, rate, frequency, dates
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
- The landing account is not stored on the schedule. It is the account earlier receipts of the
  holding landed in (always one account per holding in practice).

## Options

**A. The schedule writes recurring templates and occurrences.** One template per holding, with
occurrences carrying schedule amounts. Templates hold one fixed amount and a weekly or monthly
interval, so overrides, rate steps, USD conversion and maturity need new columns, and every
edit to the terms, an override or a rate step has to rewrite pending occurrences. Two copies
of the amount can disagree. Needs a migration (template source, holding id, per-occurrence
amount) and sync code on four write paths.

**B. The recurring screens read the schedule directly (chosen).** A "Scheduled income"
section in Recurring lists, per holding, open payment months up to the end of next month (the
same horizon occurrences use) that have no counting receipt yet. Last month stays in the list
while it is unpaid, because a payment dated the month after still counts for it. Next month is
shown but cannot be recorded until its money can have arrived. Each row is computed on read
from `ScheduleService`, so overrides, rate steps, maturity and the USD rate are whatever the
schedule says. Nothing is stored until it is confirmed.

## Confirming (option B)

`POST /api/schedule/payments` with holding, month, amount, date, landing account and category:

1. Check that the month is still open and recordable, the date falls in the month or the one
   after, the landing account is in the holding's currency and the category is passive income
   that is not a capital gain one.
2. Create the income transaction in the landing account (`transactionService.create`, async).
3. In one `runTransaction`, check again that no counting receipt holds (holding, month), then
   insert the `schedule_receipts` row, with `due_month` set when the date falls in the next month.
4. If step 3 fails, delete the transaction, as recurring confirm already does.

`GET /api/schedule/payments` returns the open months (`?_render=html` gives the Recurring
section). App passwords need `accounts:read`, `transactions:read` and `recurring:read` to list,
and `accounts:write`, `accounts:read`, `transactions:read` and `transactions:create` to record.

The form prefills the expected amount, the estimated date, the landing account of the last
receipt and its category. The same action can sit in the schedule's cell dialog for an open
month, so both screens record a payment the same way.

## Behaviour

- **Overrides and rate steps:** the expected amount is the override, else the computed amount.
  An override of zero means no payment that month, so no row.
- **USD holdings:** the row and the transaction are in USD at the schedule's amount. The
  converted figure at the latest month-end rate is shown for reference only.
- **Maturity:** the last coupon is offered as income. Principal returned is not income; the row
  says it comes back as a transfer, and it is never added to the amount.
- **Disposed holdings and closed accounts:** no rows once `disposed_on` has passed, and none
  after maturity. A closed holding account shows only its maturity month. A closed landing
  account is not prefilled; the person picks an open one.
- **Existing manual templates:** an active income template whose account is a holding's landing
  account and whose category is passive would describe the same money. The section flags it
  with an option to end the template (`POST /api/recurring/:id/complete`, status `completed`),
  never deleting it or its confirmed occurrences; only its pending occurrences after today go.
- **Counted once:** a confirmed payment is one transaction with one receipt link. The schedule
  shows it as received, its "other passive income" rows already exclude linked transactions,
  and the FIRE report counts passive income from transactions only. The recurring forecast
  reads templates, so a scheduled payment never adds to it twice; if forecasts should include
  scheduled income, they read the same computed rows.

## Migration

None for option B. A later `payout_account_id` on `account_schedules` would let a person set
the landing account before the first receipt; it is additive and optional.

## What was built

`ScheduleService.listOpenPayments` (computed from `computePayments`, overrides and counting
receipts in the window), `ScheduleService.recordPayment` and `paymentFormChoices`,
`RecurringTemplateService.complete`, the routes above with OpenAPI, a Recurring section and
the same form in the schedule's cell dialog. Unit tests cover overrides, rate steps, USD,
maturity, disposal, late payments, the rollback and the double count; one e2e flow records a
payment on Recurring and reads it as received on the schedule.

## Related

- [ADR 014](014-recurring-frequency-forecast.md): recurring frequencies and the forecast
- [ADR 016](016-fire-analytics.md): FX rates and passive income in the FIRE report
- [ADR 018](018-investment-schedule.md): the investment schedule
