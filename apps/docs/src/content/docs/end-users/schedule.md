---
title: Schedule
description: See what each bond or deposit should pay this year next to what it paid, and your recurring bills laid out by month.
draft: false
head: []
sidebar:
  label: Schedule
  order: 10
audience:
  - user
---

Schedule shows a calendar year in two views. **Income from assets** lists what each holding, such as a bond or a time deposit, should pay each month and what it actually paid. **Estimated expenses** lays out your recurring bills and installments by month.

Open it from **Schedule** in the Plan section of the sidebar.

## Add a holding

A holding is an account you already track on the Accounts page. Its schedule adds the payment terms.

1. Select **Add Holding**.
2. Pick the account, then the group: government bonds, corporate bonds or time deposits.
3. Enter the principal, the annual rate and how often it pays: every month, every 3 months, every 6 months, once a year, at maturity, or typed by hand.
4. Add the purchase date, and the first payment date and maturity date if you know them.
5. Select **Save Schedule**.

Each account has one schedule. Deleting the account removes its schedule from the page.

A time deposit added on the Accounts page with its terms already has its schedule. See [Time Deposits](/end-users/accounts/#time-deposits).

## How a month is filled

Every cell shows one amount:

- **Received**: income transactions linked to the holding for that month.
- **Expected, nothing received**: the month is over, a payment was due, and nothing is linked. The cell counts zero.
- **Edited by hand**: an amount you typed for that month.
- **Scheduled**: the amount computed from the terms.

A month counts as over once it has passed and falls inside the period you have recorded transactions for. Months before your first recorded transaction show the computed amount under "Before records".

The current month is labelled by what has arrived: **Received** once every payment due in it is linked, **Partly received** while some are still to come, and **Scheduled** before any arrive. The month's figure in the summary says the same.

Bonds pay equal amounts each period. Time deposits, payments at maturity and a short last period are worked out by the actual number of days.

For the current month on, a scheduled payment shows an estimated date, marked `~` in the grid and "est." on a phone. The day comes from the first payment date, or from the last payment you linked. A payment that has arrived shows the day it arrived instead, without the `~` (in the grid for the current month only, on a phone for every month).

## See one holding

Select a month of a holding, or on a larger screen the holding's name, to see its year as twelve bars. A filled bar is a payment received, an outlined bar is one still scheduled, and a triangle marks a payment that was missed. Below the bars are the year's income and the time left until the holding matures. **More details** has the rest of the terms.

Select a bar to open that month. If you typed something and have not saved it, you are asked before the month changes.

To replace the computed amount of a month that is not over, open **Edit the amount**, type the amount and select **Save Amount**. **Reset to Computed** brings the computed amount back.

## Record a payment

When this month's or last month's payment is still expected, open the month and fill in **Record the payment**: the amount, the date it arrived, the account it landed in and a passive income category. It is saved as one income transaction linked to the holding, the same as recording it from the Recurring page.

## Link a payment

Open a past month, then **Receipts**, to see the transactions that can pay it, and link the right one. The list is already open when a payment was missed. A transaction can be linked when:

- it is income in a category set to passive income,
- it is in the same currency as the holding,
- it is dated in that month, or in the month after for a late payment.

A transaction pays one holding only. If you later change its category, type or currency so it no longer qualifies, the link stays but stops counting and the month is marked for you to check.

## Totals and currencies

The summary shows **Received**, **Still expected** and the monthly average for the year. Above it, choose **Everyone** or one member to see their holdings. With more than two members, or longer names, the members sit in one menu. On a larger screen, choose **Exact** or **Thousands** for the amounts.

On a phone, the year is a row of twelve bars, one per month. Tap a bar to see that month in a sheet: its total, what was received and what is still expected, how many payments it has, and the three largest. A month with no income says so and counts the holdings that pay nothing in it. Swipe sideways or use the arrows to move between months, swipe the top of the sheet down to close it, and use its **View** button to open the month on the page.

A holding in your secondary currency is converted for the totals. A received month uses that month's exchange rate. Every month not received yet uses the latest stored rate, or your default rate if none is stored. Add rates under **Settings → Exchange rates**.

## Estimated expenses

This view reads your recurring expense bills and installments and places each due date in its month. Installments show their number and the month they end. Nothing here is stored separately: edit the bill on the Recurring page and the schedule follows.

Holding payments also show in the Queue on the Recurring page, marked **From the schedule**, where you can record one once it arrives. If you set up the same payment as recurring income, the Recurring page flags it so you can mark it completed.

## Related Features

- **Accounts**: the holdings themselves and their balances
- **Reports → FIRE**: passive income and how much of your spending it covers
- **Settings → Exchange rates**: the rates used to convert a second currency
