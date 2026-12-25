---
title: Transactions
description: Record, filter, import, and export transactions. Keep your financial records accurate and complete.
draft: false
head: []
sidebar:
  label: Transactions
  order: 5
audience:
  - user
---

Transactions form the foundation of your financial data. Accurate transaction records produce accurate budgets and reports.

## Viewing Transactions

The Transactions page displays all income and expense records.

![Transactions List View](https://images.allowealth.io/transactions-list-view.png)

### Transaction List

Each row shows:

- **Date** - When the transaction occurred
- **Category** - Icon and name for classification
- **Description** - Notes about the transaction
- **Account** - Where the money moved
- **Amount** - Value with currency indicator

Transactions group by date for easier scanning. The most recent transactions appear first.

### Month Navigation

Use the month selector in the header to view transactions from different periods. Select **Today** to return to the current month.

**See transactions** on the Reports [Creeping up](/end-users/reports/#creeping-up) card opens three months at once. The month selector then shows the range, such as Sep to Nov 2026. Choose any month to go back to one month.

### Type Filter

Toggle between **Expenses** and **Income** using the tabs. The page defaults to the **Expenses** view.

## Adding Transactions

![Add Transaction Modal](https://images.allowealth.io/transactions-add-modal.png)

### Add a Single Transaction

1. Click **New Transaction** in the action bar.
2. Select the **Expense** or **Income** tab.
3. Fill in the form:
   - **Amount** - The transaction value
   - **Title** - Transaction description
   - **Category** - Select from your category list
   - **Date** - When it occurred (defaults to today)
   - **Account** - Where the money came from or went to
4. Click **Save Entry**.

The transaction appears immediately in the list.

The account list holds only accounts you can pay from or be paid into. An expense can come from a cash, bank or e-wallet account, or a credit card. Income lands in a cash, bank or e-wallet account. Investment, deposit and loan accounts are left out; record money moving into them as a transfer. When you edit a transaction that already sits on one of those accounts, the form keeps it selected.

## Filtering Transactions

The toolbar above the list holds the **Expenses**/**Income** toggle, a search field and a **Filters** button. On a phone the search field is inside **Filters**.

### Available Filters

- **Search** - Find by description text
- **Category** - Filter by one or more categories
- **Account** - Show transactions from specific accounts
- **Member** - Filter by the user who created the transaction

### Apply Multiple Filters

1. Click **Filters**. The number on the button shows how many filters are on.
2. Tick one or more categories and accounts, or pick a member.
3. Results update as you choose.

Each active filter shows as a chip under the toolbar. Click the **×** on a chip to remove that filter, or **Clear all** to remove them all. The month and the Expenses/Income choice stay as they are.

While a filter is on, the list starts with the number of matching transactions and their total. The summary strip above the toolbar always covers the whole month, or every month in the range.

## Editing Transactions

### Transaction Details

Click or tap a transaction to see its details. On a computer they open in a panel on the right; click another row to switch to it. On a phone they open from the bottom of the screen. The details hold **Edit**, **Duplicate**, **Delete**, **View edit history** and **Convert to recurring**.

### Edit a Single Transaction

1. Find the transaction in the list.
2. On a computer, point at the row and click the pencil. On a phone, swipe the row left and tap **Edit**. You can also open the row's details and choose **Edit**.
3. Modify fields as needed.
4. Click **Save**.

### Bulk Edit

Select multiple transactions to apply changes to all:

1. Open the **⋯** menu next to **New Transaction** and choose **Select transactions**. On a computer you can also point at a row and tick the box that replaces its category icon; on a phone, press and hold a row.
2. Tick each transaction, or use **Select all**. With a keyboard, press Enter on a row to tick it. **Done**, or **Done selecting** in the **⋯** menu, leaves select mode, and so does deleting the selection.
3. Choose an action from the bulk action bar:
   - **Change Category** - Apply a new category to all selected
   - **Change Account** - Move transactions to a cash, bank or e-wallet account, or, for expenses, a credit card
   - **Delete** - Remove all selected transactions
4. Confirm the action.

## Deleting Transactions

### Delete a Single Transaction

1. On a computer, point at the row and click the bin, or open the row's details and click **Delete**.
2. Confirm in the dialog.

On a phone, swipe the row left and tap **Delete**, or keep swiping. The row goes at once and **Undo** stays on screen for a few seconds.

### Bulk Delete

1. Select multiple transactions (see **Bulk Edit**).
2. Click **Delete** in the bulk action bar.
3. Confirm the number of transactions to delete.
4. Click **Delete All**.

_Warning: Deletion permanently removes transactions. This affects budgets and reports. Export data before bulk deletion if you need a backup._

## Importing Transactions

Import multiple transactions from a CSV file.

### Prepare Your CSV

Your file should contain these columns:

- `date` - Transaction date (YYYY-MM-DD format)
- `amount` - Transaction amount
- `description` - Transaction notes
- `category` - Category name (must exist in your workspace)
- `account` - Account name (must exist in your workspace)
- `type` - "expense" or "income"

### Import Steps

1. Open the **⋯** menu next to **New Transaction** and choose **Import CSV**. It is also in **Settings > Data**.
2. Select your CSV file.
3. Map CSV columns to Allowealth fields if needed.
4. Review the import preview.
5. Click **Import**.

Failed rows display with error messages. Fix the CSV and re-import failed rows.

## Exporting Transactions

Export transactions to CSV for backup or external analysis.

### Export Steps

1. Apply filters to select the transactions you want.
2. Open the **⋯** menu next to **New Transaction** and choose **Export CSV**. It is also in **Settings > Data**.
3. The file downloads automatically with a timestamp in the filename.

Exported files contain all transaction fields plus metadata like the creation date.

## Transferring Between Accounts

Record money moved between your own accounts:

1. In **Accounts**, click **Transfer** in the action bar.
2. Select the source account.
3. Select the destination account.
4. Enter the amount.
5. Add a description (optional).
6. Click **Transfer**.

A transfer is one entry that shows in both accounts. It is not income or an expense, so it does not appear in the Transactions list. To fix or delete one, see [Edit or Delete a Transfer](/end-users/accounts#edit-or-delete-a-transfer).

## Pagination

Transaction lists paginate when you have more than 25 records. Use the pagination controls at the bottom:

- **Previous** / **Next** - Move one page
- **First page** / **Last page** (double arrows) - Jump to either end
- **Page indicator** - Shows current page and total pages

## Troubleshooting

### Transaction Not Appearing

1. Check that the month selector matches the transaction date.
2. Clear all filters.
3. Verify the transaction saved (check for success notification).
4. Refresh the page.

### Import Fails

1. Verify CSV format (dates as YYYY-MM-DD).
2. Confirm category and account names match exactly.
3. Check for special characters in descriptions.
4. Ensure amounts are numbers without currency symbols.

### Cannot Edit Transaction

1. Verify you have permission (admins can edit all; members edit their own).
2. Check if the transaction is part of a transfer (open it from the account's page or the Dashboard).
3. Confirm the account remains open.

### Duplicate Transactions

1. Use search to find duplicates by amount.
2. Select duplicates with checkboxes.
3. Use bulk delete to remove extras.
4. Consider using import matching to prevent future duplicates.

## Best Practices

- **Add transactions daily** - Prevents backlog and forgotten expenses.
- **Use consistent descriptions** - Makes searching easier.
- **Categorize immediately** - Uncategorized transactions distort reports.
- **Review weekly** - Catch errors before they compound.
- **Export monthly** - Maintain external backups.
