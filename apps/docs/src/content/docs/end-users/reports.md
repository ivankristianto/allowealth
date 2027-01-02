---
title: Reports
description: Analyze spending patterns, income trends, and category breakdowns with monthly and yearly financial reports.
draft: false
head: []
sidebar:
  label: Reports and FIRE
  order: 8
audience:
  - user
---

Reports help you understand financial patterns over time. Use them for monthly reviews, budget adjustments, and long-term planning.

## Report Types

### Monthly Reports

View one month in detail:

- **Income vs Expenses** - Total money in and out
- **Category Breakdown** - Where spending went
- **Trend Comparison** - This month versus previous months
- **Member Summary** - Spending by person (multi-user workspaces)
- **Recurring Analysis** - Fixed versus variable expenses

### Yearly Reports

View annual summaries:

- **Annual Totals** - Full year income and expenses
- **Monthly Trends** - Spending patterns across all months
- **Category Annual View** - Yearly totals by category

Switch between monthly and yearly views using the toggle in the header.

### FIRE Report

Open **FIRE** from the Reports overview. It reads a range of months, chosen with links or a month picker, and shows:

- **Headline figures**: true savings rate, true monthly burn, spot net worth, liquid runway and passive coverage (how much of your burn passive income pays for)
- **FIRE simulator**: change the return, target age, excess cash, installments or spending trim and see the portfolio at your target age
- **Compare your options**: see how old you would be if you keep saving, stop saving early and let the money grow, or go part-time
- **Monthly income vs net burn**: a chart with the same figures as a table
- **Top categories**, **Asset and currency allocation**, **Installment roll-off** and **Sinking funds**

All amounts are in your primary currency. A month in your secondary currency converts at that month's exchange rate, and balances convert at the latest one. If a rate is missing, the report says so and links to **Settings → Exchange rates**.

Averages divide by the months from your first record in the range, so months before you started tracking do not count as zero spending. The basis is printed under the burn figure.

How a category counts toward burn is set on the category under **Counts toward burn as**: everyday spending, fixed obligation, pass-through (paid back or passed on) or forced savings. Income counts as passive when the category's **Income Source** is set to passive income.

**Classification check** appears above the headline figures when something may be counted wrong:

- a category still counted as everyday spending whose name suggests the money is paid back (reimbursement, on behalf, work expenses and the like), or that is 20% or more of spending in the range
- an account filed as Other, which is left out of invested net worth

Open it to change how a category counts, or to set an account to Gold, Insurance cash value or Retirement. When one is already right, save it with **keep as is** and it is not listed again while it stays that way. The page reloads its figures right away, and a line under the headline figures says what changed: annualized burn, invested plus gold and the FIRE number, each with its earlier value when it moved.

**Where to put your next deposit** splits a deposit across stocks, bonds, mutual funds and gold to move them toward your target mix, without selling anything. Choose **Set target mix** and enter whole percentages that add up to 100%. Then enter a deposit and the card splits it to bring your mix closer to the target, counting the deposit itself. A class at or slightly above its target can still get a part. Each class shows its share now, its target and the gap in points. The deposit starts from the monthly top-up saved on the Forecast page, and changing it here does not change the forecast.

Only those four classes count in this card, so its shares differ from **Asset and currency allocation**. The card says when some balances are over 30 days old, or when an account is left out because it has no exchange rate.

**Installment roll-off** lists installments in two groups. Those in household burn show what they cost a month and the burn they free once they end. Those in a pass-through or forced-savings category are listed apart with their own total, because they were never part of burn.

## Summary Cards

The top section displays key metrics:

- **Total Income** - All income received in the period
- **Total Expenses** - All money spent
- **Net Savings** - Income minus expenses

Account totals, debt and net worth are under **Current wealth**, lower on the page. The Expense Report shows how much of the budget is used.

## Creeping Up

The **Creeping up** card on the Reports overview lists spending categories that keep rising. It compares the monthly average of the last three full months with the average of the three months before them. The card names those months.

A category is listed when both are true:

- its average over the last three full months is more than 10% higher
- each of those three months is above the earlier average, so one expensive month does not list it

The current month never counts, and the card stays on the latest full months when you choose another period. It counts the same expenses as the Expense Report, in the selected currency. Categories without spending in the earlier three months are left out.

Select a category to see the extra amount a month and a chart of the six months. **See transactions** opens Transactions with that category over the last three full months.

The card is hidden when no category is rising, or when your records in that currency cover less than six full months.

## Charts

### Expense Breakdown (Donut Chart)

Visual representation of spending by category. The top categories display individually. Smaller categories group as "Other."

Hover over segments to see exact amounts and percentages. The same figures are in the table below.

### Income vs Expenses (Bar Chart)

Compare income and expenses over time:

- **Monthly view** - Shows current month plus previous two months
- **Yearly view** - Shows all months in the selected year

Green bars represent income. Red bars represent expenses.

### Recurring Breakdown (Monthly Only)

Pie chart showing:

- **Recurring** - Fixed monthly expenses (rent, subscriptions)
- **One-time** - Variable expenses (groceries, dining out)

This helps identify how much spending is fixed versus flexible.

## Category Intelligence Table

Detailed breakdown of each expense category:

| Column   | Description            |
| -------- | ---------------------- |
| Category | Name and icon          |
| Spent    | Total amount spent     |
| Budget   | Monthly limit (if set) |
| Status   | Share of budget used   |

### Sort and Filter

- Use the search box to find specific categories
- Click **View Details** on any row to see transactions

### Drill-Down

Click any category to view:

- All transactions in that category
- Individual transaction amounts
- Dates and descriptions
- Option to edit transactions

## Member Spending Table (Multi-User)

Workspaces with multiple members show a spending summary per person:

- **Member** - Name of the workspace member
- **Income** and **Expenses** - What they recorded
- **Share** - Their part of total spending
- **Net** - Income minus expenses
- **Txns** - Number of entries

This helps identify who is contributing data and spending amounts.

## Using the Period Selector

### Monthly Selection

1. Ensure **Monthly** view is active
2. Click the month dropdown
3. Select the desired month
4. Data updates automatically

### Yearly Selection

1. Switch to **Yearly** view
2. Click the year dropdown
3. Select the desired year
4. View updates to show all months

## Reading and Interpreting Reports

### Healthy Patterns

Look for these positive indicators:

- **Savings Rate** - Net savings at least 20% of income
- **Consistent Categories** - Regular monthly spending patterns
- **Budget Adherence** - Most categories under 100%
- **Recurring Ratio** - Fixed expenses under 50% of total

### Warning Signs

Watch for these issues:

- **Declining Savings** - Net savings decreasing month over month
- **Budget Overruns** - Multiple categories consistently exceeded
- **Category Spikes** - Unusual one-month increases
- **Missing Data** - Gaps in transaction history

## Exporting Reports

Reports currently display on screen. To export data:

1. Navigate to **Transactions**
2. Filter by the desired period
3. Open the **⋯** menu next to **New Transaction** and choose **Export CSV**. The file holds the transactions the list shows
4. Use the exported data in spreadsheet software for custom reports

## Troubleshooting

### Report Shows No Data

1. Check you have transactions in the selected period
2. Confirm the currency selector matches your transaction currencies
3. Try switching between monthly and yearly views

### Category Totals Look Wrong

1. Verify all transactions use the correct category
2. Check for duplicate transactions
3. Confirm transaction dates fall in the report period

### Charts Not Rendering

1. Refresh the page
2. Check browser compatibility (modern browsers required)
3. Disable browser extensions that block scripts
4. Try a different browser

### Member Data Missing

Member tables only appear in multi-user workspaces. If you expect member data:

1. Confirm other members have joined the workspace
2. Verify those members have added transactions
3. Check your permission level (admins see all members)

## Best Practices

### Monthly Review Routine

1. Generate the monthly report on the first of each month
2. Review category breakdowns for surprises
3. Compare to the previous month
4. Adjust budgets for the new month based on findings

### Annual Planning

1. Generate a yearly report each December
2. Identify spending trends
3. Calculate average monthly expenses
4. Set next year's budget based on actuals

### Investigation Workflow

When you spot an anomaly:

1. Note the category and amount in the report
2. Click through to category details
3. Review individual transactions
4. Fix miscategorized or duplicate items in Transactions
5. Re-run the report to confirm resolution

## Related Features

- **Budget** - Adjust category limits based on report findings
- **Transactions** - Clean up data affecting reports
- **Forecast** - Use historical data to project future wealth
