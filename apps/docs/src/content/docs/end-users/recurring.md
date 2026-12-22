---
title: Recurring Transactions
description: Manage repeating transactions like subscriptions, bills, and salary. Track upcoming activity and automate your financial record-keeping.
draft: false
head: []
sidebar:
  label: Recurring
  order: 9
audience:
  - user
---

Recurring transactions handle predictable money movement. Set up subscriptions, bills, and income once. Allowealth keeps upcoming occurrences visible and ready to review.

![Recurring Overview](https://images.allowealth.io/recurring-overview.png)
_The Recurring page displays pending items and your full template list._

## The Four Views

The row at the top of Recurring stays in the same place in every view:

- **Queue** - What is due in the month you choose, ready to confirm or skip. Recurring opens here.
- **Calendar** - The same month, day by day.
- **Templates** - The recurring items you set up, and the holdings that pay you.
- **Coverage** - How far your passive income covers your recurring expenses, with your projected cashflow. See [Recurring Coverage](/end-users/recurring-forecast).

The month you choose stays when you move between views. **New Recurring** is at the top of all four.

## Month Totals

At the top of the Queue and the Calendar, **Recurring** with the month you select shows that month's recurring Income, Expenses and Net. Each total counts every recurring item due that month, whether it is already received or paid or still pending. Under each total, a smaller line splits it into what is already received or paid and what is still pending, for example "Received Rp10.000.000 · Pending Rp2.000.000". Skipped items are left out. Credit card bills are left out too, because the purchases on the card already count as expenses. Each currency has its own total; amounts are never converted between currencies.

## Pending Occurrences

The Queue shows the transactions that need your attention. Next to the counts above the list, choose **Income** or **Expenses** (**Inc** and **Exp** on a phone) to see one type, or **All** for both.

In the current month, the queue also lists last month's recurring items that are still pending, marked **Overdue**, as the dashboard's **Upcoming Bills** does. They stay out of this month's totals. If you already recorded that payment as a transaction, **Skip** the item so it is not counted twice.

### Confirm an Occurrence

When an expense is due or an income arrives:

1. Locate the pending occurrence.
2. Review the details.
3. Click **Confirm** (checkmark icon).
4. Allowealth records the transaction to your ledger.
5. The occurrence disappears from pending.

### Skip an Occurrence

When a scheduled transaction does not happen:

1. Locate the pending occurrence.
2. Click **Skip** (X icon).
3. The occurrence disappears from pending.
4. The template continues generating future occurrences.

**Example:** Skip a gym membership charge for a month you paused service.

## Next 6 Months

Below the queue and the calendar, **Next 6 months** lists what is coming in each of the six months after this one: recurring items and the payments your holdings' schedules expect. Each month is a row you can open or close, with its item count and its income and expense totals. A month with nothing due still shows, marked **Nothing scheduled**. To act on an item, wait for its month and use the queue. The month selector reaches six months ahead, so the queue and calendar can show those months too.

## Scheduled Income

When a holding has a schedule (see [Schedule](/end-users/schedule/)), its coupon and interest payments for the month you are viewing appear in the queue next to your recurring items, marked **From the schedule**. The amounts come from the schedule: a hand-edited month or a rate change shows here too. The calendar shows each payment on its expected date; one with no expected date is listed above the calendar. Once a payment is recorded or linked, it leaves the queue, the same as a confirmed recurring item, and shows on the calendar as **Received** on the day it arrived. Last month's payment recorded this month shows on this month's calendar on the day it arrived, marked with the month it paid (for example "Nov received"), and in its own month above the calendar, with its date. The queue's counts and the **Income** filter include only payments still to act on, and the month totals add the month's payments to Income (received or still expected), with a note counting them.

1. Select **Record** on a payment that has arrived.
2. Check the amount and the date it arrived, then pick the account it landed in and a passive income category. The holding's **Pays into** account is filled in, or, when none is set, the account its last payment landed in. A closed account is never filled in. The category of its last payment is filled in too.
3. Select **Record Payment**. The payment is saved as one income transaction, linked to the holding, the row leaves the queue, the calendar shows it as **Received**, and the month shows as received on the Schedule page.

Last month's payment stays in this month's queue as overdue while it has not arrived, because money that arrives a month late still counts for the month it was due. It is not added to this month's totals. On the Schedule page it counts in the month it was due; the FIRE report and the monthly summary count it by the date it arrived, so a December coupon that arrives in January sits in December on the schedule and in January in the reports. A payment in a month before last that never arrived shows as overdue in its own month, with a link to the Schedule page instead of **Record**. Payments in later months show as upcoming and can be recorded only once their month starts. At maturity only the last coupon is listed; the principal comes back as a transfer, not as income.

If a recurring income in a passive category pays into the same account as a holding, a line under the month totals says how many incomes may be entered twice. Select it to see which ones, then select **Mark completed** to end that recurring income. Its past confirmed payments stay.

## Recurring Templates

The Templates view lists your active, paused and completed templates in two tabs: **Income** and **Expenses**. It opens on Income. Switching tabs goes back to the first page, and the search applies to whichever tab is open. When you save a template of the other type here, the list switches to its tab and clears the search so you can see it.

Cancelled templates are hidden. When the open tab and search have any, a **Show cancelled** button next to the tabs (**Cancelled** on a phone) shows how many and lists them when you turn it on. The choice stays in the page address. It also puts the skipped and unpaid items of cancelled templates back on the calendar; their confirmed payments show on the calendar either way. Unpaid items of cancelled templates never count in the totals, the queue, **Next 6 months** or the dashboard. Payments already made on them stay in that month's totals.

The Income tab also lists each holding whose schedule still has a payment ahead, marked **From schedule**, before your recurring templates. The row shows the next payment month and expected date (or last month's payment, marked not received, while it is still open), the amount (for a USD holding, with the rupiah amount for reference), how often it pays, and the account it pays into: the payout account set on the holding, or else the account its last payment landed in. These rows come from the Schedule page, so they cannot be edited, paused or cancelled here. Select one to open its month on the Schedule page, scrolled to that holding. Record the payment from the Queue when the money arrives. A holding that has matured, been sold or closed with nothing left to pay is not listed.

### Create a New Template

![Recurring Form](https://images.allowealth.io/recurring-form.png)
_The New Recurring form simplifies scheduling regular payments and income._

1. Click **New Recurring** at the top of any view.
2. Complete the form:
   - **Name** - Use a specific label (e.g., "Rent - Apartment 4B").
   - **Type** - Choose Expense or Income.
   - **Amount** - Enter the fixed amount or expected average.
   - **Category** - Select the appropriate reporting category.
   - **Account** - Choose where the money moves. Expenses can use a cash, bank or e-wallet account, or a credit card; income uses a cash, bank or e-wallet account.
   - **Schedule** - Set how often it repeats with presets such as Weekly, Monthly, Quarterly, Semi-annual, or Annual.
   - **Start Month** - Pick when the schedule begins.
   - **End** - Leave it on No end for ongoing bills, subscriptions, or salary. Choose **End by count** or **End by date** for temporary schedules.
   - **Installment** - Enable this only for fixed-count schedules, like loans or device plans.
3. Click **Save recurring**.

### Manage Existing Templates

Find any template in the list and click the **Actions** button (three dots) to manage it:

- **Edit** - Modify the schedule, amount, or details. On an active template, a schedule change (day, frequency, start, end or count) replaces every pending occurrence, overdue ones included, with dates on the new schedule. Confirmed and skipped occurrences stay as they are and keep their place in the count: after the start date moves, the new schedule has one date fewer for each of them, and the first pending date can match one they already show.
- **Pause** - Stop generating occurrences temporarily. Resume anytime.
- **Delete** - Remove the template and cancel its pending occurrences. Confirmed past transactions remain intact.

### Recurring Workflow Tips

1. Confirm completed or received occurrences before creating replacements by hand.

If the same occurrence appears twice:

- Keep the confirmed entry and delete the duplicate only if you created a manual replacement.
- Check the template before confirming again so future occurrences stay accurate.

For variable recurring amounts:

- Edit the occurrence at confirmation time if the latest bill or income differs from the usual estimate.
- Update the template amount when the new value becomes the ongoing default.

- **Dashboard** - Upcoming recurring activity appears in the Cash Flow widget.

## Coverage

![Recurring Coverage](https://images.allowealth.io/recurring-forecast.png)
_The Coverage view projects your recurring cash flow for the next 12 months._

See how much of your recurring expenses your passive income covers, and your projected cashflow for the next 12 months:

1. Select **Coverage** at the top of Recurring.
2. Review the comparison, then the table showing each template with monthly columns.
3. Filter by account, type, or status.
4. Review income and expense totals by currency.

See [Recurring Coverage](/end-users/recurring-forecast) for more details.
