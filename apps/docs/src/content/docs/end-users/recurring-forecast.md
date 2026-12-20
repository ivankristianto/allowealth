---
title: Recurring Forecast
description: View a 12-month projection of recurring income and expenses. Plan cash flow with filtered, per-currency totals.
draft: false
head: []
sidebar:
  label: Recurring Forecast
  order: 10
audience:
  - user
---

The recurring forecast shows projected cash flow from your recurring templates over the next 12 months. Use it to plan ahead, spot gaps, and verify your income covers your expenses.

## Accessing Forecast

1. Navigate to **Recurring** in the sidebar
2. Click the **Forecast** button in the page header
3. The forecast table loads with all active templates

## Passive Income vs Recurring Expenses

The top of the page compares the payments your holdings are scheduled to make with your recurring expenses, month by month. It answers one question: does passive income pay for what recurs?

- **Scheduled passive income** comes from the [investment schedule](/end-users/schedule): coupons, interest and the last coupon at maturity. A past month shows what you received once it is closed (it lies between your first and last recorded transaction); until then, and for months to come, it shows what the schedule expects. Returned principal is a transfer, so it never counts as income. A payment in another currency uses the schedule's exchange rate, named under the table.
- **Recurring expenses** are your active expense templates. Paused templates are left out, in past months too, and so are templates in a pass-through or forced savings category, the same rule the FIRE report uses.
- **Bills only** shows the comparison without installments, for the costs that stay after a loan or a paid-off purchase ends.

The figures cover this month and the next eleven:

- **Coverage** - Scheduled income as a share of recurring expenses
- **Gap or surplus** - Income minus expenses
- **First covered month** - The first month whose income meets its expenses
- **Average monthly burn** - The same income against the FIRE report's average monthly burn, which covers all your spending, not only what recurs (pass-through and forced savings stay out)

The table and the phone list also show the last three months, and a running total from this month. Coupons arrive in lumps, so the running total often tells more than a single month.

Recurring income templates are not part of this comparison. Record holding payments through the schedule, so each one counts once.

## Reading the Table

The forecast displays a grid:

- **Rows** — One row per recurring template
- **Columns** — One column per month for the next 12 months
- **Cells** — The projected amount for that template in that month, or empty if no occurrence falls in that month

Templates are grouped by type (income and expense) for easy scanning.

### Color Coding

- **Green** amounts indicate income
- **Red** amounts indicate expenses
- **Empty cells** mean no occurrence is scheduled that month

## Filtering

Narrow the forecast to focus on what matters.

### By Account

Filter to see recurring transactions for a specific account:

1. Open the **Account** filter
2. Select one or more accounts
3. The table updates to show only matching templates

### By Type

Show only income or only expenses:

1. Open the **Type** filter
2. Select **Income** or **Expense**
3. Review the filtered projection

### By Status

Focus on active templates or include paused ones:

1. Open the **Status** filter
2. Select **Active**, **Paused**, or both
3. Paused templates show projected amounts if they were resumed

## Understanding Totals

The bottom of the forecast table shows summary rows:

- **Total Income** — Sum of all income templates per month
- **Total Expense** — Sum of all expense templates per month
- **Net Cash Flow** — Income minus expenses per month

Totals are grouped by currency when you have templates in multiple currencies.

## Limitations

- **Projections, not guarantees** — Forecast uses the template amount. Variable bills (utilities, credit cards) will differ from actual amounts.
- **Paused templates excluded** — Paused templates do not appear in totals unless you filter to include them.
- **12-month window** — The forecast covers the next 12 months from the current date. It does not extend further.
- **No historical data** — The forecast looks forward only. Use the Transactions page for past records.

## Related Features

- [Recurring Transactions](/end-users/recurring) — Manage templates and confirm occurrences
- [Transactions](/end-users/transactions) — View confirmed recurring transactions
- [Budget](/end-users/budget) — See how recurring expenses affect category budgets
- [Dashboard](/end-users/dashboard) — Upcoming bills appear in the Cash Flow widget
