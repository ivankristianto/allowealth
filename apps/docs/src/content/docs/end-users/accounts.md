---
title: Accounts
description: Manage your financial accounts, track balances, transfer funds, and monitor net worth across liquid, non-liquid, and debt accounts.
draft: false
head: []
sidebar:
  label: Accounts
  order: 7
audience:
  - user
---

import { Steps, Tabs, TabItem } from '@astrojs/starlight/components';

Accounts are the foundation of your financial tracking in Allowealth. They represent where your money lives and what you owe. By organizing accounts into classes, you can see a complete picture of your financial health.

## Overview of Accounts

![Accounts Overview](https://images.allowealth.io/accounts-overview.png)

Allowealth groups accounts into three main categories:

- **Liquid Accounts**: Cash, bank accounts, and e-wallets that you can access immediately.
- **Non-Liquid Accounts**: Investments like mutual funds, bonds, stocks, and cryptocurrency. An account in a category with no type of its own, such as Other, has a **Report as** choice: gold, insurance cash value or retirement. Reports and the FIRE allocation use it.
- **Debt Accounts**: Credit cards and loans that represent your liabilities.
- **Time Deposits**: Fixed-term deposits get their own section under Liquid, soonest maturity first. They count as assets but not as liquid money, so they are never offered for paying an expense.

### Portfolio Summary

The summary cards at the top of the page provide an instant view of your financial position:

- **Total Accounts**: The sum of all your liquid and non-liquid assets.
- **Total Debt**: The total of all your liabilities.
- **Net Worth**: Your total assets minus your total debt.
- **Account Allocation**: A visual breakdown of how your wealth is distributed across different account types.

### Time Navigation

Use the month selector at the top to view historical snapshots. Past months show read-only data, while the current month allows full editing and balance updates. Click **Today** to return to the current period.

## Add New Accounts

You can register accounts individually or add several at once using the bulk tool.

<Tabs>
  <TabItem label="Single Account">
    ![Add New Account](https://images.allowealth.io/accounts-add-new.png)

    <Steps>
    1. Click **Add new account** in the action bar.
    2. Enter a descriptive **Account Name** (e.g., "Chase Checking").
    3. Select an **Account Category** to group similar accounts.
    4. Choose the **Currency** for this account.
    5. Enter the current **Initial Balance**.
    6. Click **Register Account**.
    </Steps>

  </TabItem>
  <TabItem label="Bulk Add">
    ![Bulk Add Accounts](https://images.allowealth.io/accounts-bulk-add.png)

    <Steps>
    1. Click **Bulk add accounts** in the action bar.
    2. For each account, enter the name, type, currency, and balance.
    3. Use **Add Row** to include more accounts.
    4. Click **Create Accounts** when you are ready.
    </Steps>

  </TabItem>
</Tabs>

## Time Deposits

Add a time deposit with **Add new account** and the **Time Deposit** category. The form then asks for its terms, and one save creates the account and its schedule:

- **Amount placed**: the principal. Schedule uses it, so you do not enter it twice.
- **Rate, % a year**: the rate as it lands in the bank.
- **Placed on** and **Term**: 1, 3, 6 or 12 months, or a maturity date of your own.
- **Interest paid**: at maturity or every month.
- **Interest goes to**: the account the interest is paid into.

Each deposit row shows its rate, its maturity date and the days left. Once a deposit matures it moves to the top of the section with two actions:

- **Roll over** records the interest for the term that ended and starts the next term on the same account. Payments already received stay on Schedule.
- **Close deposit** records the interest, moves the balance to the account you choose as a transfer, and closes the deposit.

## Manage Account Balances

Keep your financial data accurate by recording balance changes as they happen.

### Update a Balance

![Update Balance](https://images.allowealth.io/accounts-update-balance.png)

<Steps>
1. Click the account in the list to open its details, then click **Update**. On a computer you can also hover the row and click **Update**.
2. Select the **Date** the new balance was recorded.
3. Enter the **New Balance**.
4. Add an optional **Note** to document the reason for the change.
5. Click **Update Value**.
</Steps>

### Credit Card Balances

A credit card's balance follows its transactions. It starts from the card's opening balance, goes up with each purchase on the card and each transfer out of it (a cash advance), and goes down with each refund and each payment into it. You do not need to update it by hand.

If the balance is off, for example because older purchases were never recorded, open the card's details and click **Set opening balance**. The amount you enter becomes the card's new opening balance as of the date you pick. Transactions dated on or before that date are treated as already included, and only later ones move the balance.

The **Credit cards** panel on Recurring shows one statement cycle at a time. The account balance is everything still owed on the card, so it includes the current cycle and any earlier bill that is not paid yet.

### View Balance History

![Account History](https://images.allowealth.io/accounts-history.png)

To see how an account balance has changed over time, click the account to open its details, then click **Timeline**. This displays a chronological list of all recorded balance updates and transfers.

### Edit Account Details

![Edit Account](https://images.allowealth.io/accounts-edit.png)

You can modify an account's name, category, or owner at any time:

<Steps>
1. Click the account to open its details.
2. Click **Edit**.
3. Update the information in the modal.
4. Click **Save Changes**.
</Steps>

### View Full Details

![Account Details](https://images.allowealth.io/accounts-details.png)

Click the **Details** link or the account name to open the dedicated account page. This view provides a deep dive into the account's performance, current status, and full transaction history.

## Transfer Between Accounts

Record money moving between your own accounts without affecting your income or expense reports.

![Transfer Between Accounts](https://images.allowealth.io/accounts-transfer.png)

<Steps>
1. Click **New Transaction** (the **+** button on a phone) and choose **Transfer**. To start from one account, open its details and click **Transfer**.
2. Select the source account in the **From** field.
3. Select the destination account in the **To** field.
4. Enter the **Amount** to move.
5. Add an optional **Note**.
6. Click **Transfer**.
</Steps>

_Note: The transfer is dated today._

### Exchange Between Currencies

When the **From** and **To** accounts use different currencies, for example when you change dollars back to rupiah, the same Transfer form records an exchange.

<Steps>
1. Choose the two accounts. The form shows **Amount sent** and **Amount received**.
2. Enter the **Amount sent** in the From currency and the **Amount received** in the To currency, as your bank or money changer gave them.
3. Check the rate under the amounts. It is worked out from the two amounts, both ways (for example 1 USD = 16.300 IDR and 1 IDR = 0.0000613 USD). The app does not look up rates.
4. Click **Transfer**.
</Steps>

The From account goes down by the amount sent and the To account goes up by the amount received. Like any transfer, an exchange is not income or an expense, and each currency's totals stay separate. In the account's transactions it shows as one row with both amounts. Tap it to edit or delete it, as with any transfer.

### Edit or Delete a Transfer

<Steps>
1. Open the transfer from the account's page or from Recent Transactions on the Dashboard.
2. Click **Edit** to change the amount, date, accounts or note, then **Save Changes**. Or click **Delete** and confirm.
</Steps>

Both accounts end up as if the transfer had been entered that way from the start, and earlier month-end balances follow. If you pick an account in another currency, the form asks for the amount received and saves an exchange. If the currencies match again, it becomes a plain transfer.

- **Card payments:** the card's balance and its bill follow the change. A payment made with **Pay** keeps its bill while the card stays the same and the date is after the statement date. Otherwise it settles the oldest unpaid bill that had closed by its date.
- **Balances you set by hand:** a balance you entered with **Update balance** after the transfer stays in the history. The current balance still moves by the difference, so check it afterwards. A credit card does not move if you set its balance after the payment date.
- **Imported transfers:** a transfer from a CSV file never changed your bank balances, so editing or deleting it does not change them either. It cannot become an exchange.
- **Deactivated accounts:** reopen the account from **Closed accounts** first. This includes the transfer made when you closed a time deposit: reopen the deposit, then delete the transfer.

### Pay a Credit Card

Hover a credit card row and click **Pay**, or open the card's details and click **Pay**. When the card has an unpaid statement, this opens **Pay card bill** with the amount still due on the oldest one. Otherwise it opens a transfer to the card.

## Organize with Categories

Categories help you group accounts for better reporting and organization.

![Manage Categories](https://images.allowealth.io/accounts-categories.png)

<Steps>
1. Click **Categories** in the action bar.
2. Click **Add Category** to create a new group.
3. Assign a name and a color for easy identification.
4. When adding or editing an account, select the category from the dropdown menu.
</Steps>

## Close and Archive Accounts

If you no longer use an account, you should deactivate it rather than delete it. This preserves your historical financial data.

<Steps>
1. Click the account to open its details.
2. Click **Deactivate**.
3. Confirm that you want to close the account.
</Steps>

Deactivated accounts are moved to the **Closed Accounts** view and no longer appear in your active lists.

![Closed Accounts](https://images.allowealth.io/accounts-closed.png)

## Best Practices

- **Update Regularly**: Record liquid account balances weekly and investment balances monthly.
- **Use Clear Names**: Name accounts uniquely (e.g., "Ally Savings - Emergency Fund") to avoid confusion.
- **Preserve History**: Always close inactive accounts instead of deleting them to maintain accurate net worth reports.
- **Filter Your View**: Use the search bar or the owner filter to quickly find specific accounts in a large portfolio.
