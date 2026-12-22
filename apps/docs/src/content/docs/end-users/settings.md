---
title: Settings
description: Configure workspace preferences, manage members, and control data settings.
draft: false
head: []
sidebar:
  label: Settings
  order: 11
audience:
  - user
---

Settings control how your workspace operates. Access preferences, member management, and configuration options.

## Navigation

Settings organizes options into tabs:

- **General** - Workspace name, currencies, display preferences
- **Members** - User management and invitations
- **Notifications** - Alert preferences (coming soon)
- **Data** - Maintenance and export options (coming soon)

Click any tab to view its settings.

## General Settings

### Workspace Name

The name appears in the header and invitation emails.

**Admins can:**

1. Click into the name field
2. Enter a new name
3. Save changes

**Members see:**

- The current name displayed
- A note that only admins can edit

### Currency Settings

Set primary and secondary currencies for multi-currency workspaces.

#### Primary Currency

The main currency for your workspace. All reports and summaries display in this currency by default.

#### Secondary Currency

Optional additional currency. Use this if you maintain accounts or receive income in multiple currencies.

#### Changing Currencies

Currency settings lock after you create:

- Your first account, or
- Your first transaction, or
- Your first budget

**Before locking:** Choose carefully. You cannot change currencies later without resetting the workspace.

**After locking:** The currency selectors disable. Contact support if you need changes.

#### Decimals

Each currency in use has a **Hide decimals** switch, off by default. With it on, every amount in that currency shows in whole units across the app, rounded to the nearest unit (Rp1.500.000,25 shows as Rp1.500.000, and Rp1.500.000,50 as Rp1.500.001). Other currencies keep their decimals.

The switch changes the display only. Stored amounts, totals, CSV exports and edit forms keep every digit. A total is added up from exact amounts and then rounded, so a column of rounded rows can differ from its rounded total by one unit.

### Week Starts On

Select which day begins your financial week:

- **Monday** - Standard business week (default)
- **Sunday** - Common in some countries

This affects weekly report groupings and calendar displays.

## Members

Manage who can access your workspace.

### Viewing Members

The members list shows:

- **Name** - Display name
- **Email** - Login address
- **Role** - Admin or Member
- **Joined** - Date added
- **MFA Status** - Whether two-factor authentication is enabled

### Inviting Members (Admins Only)

1. Click **Invite Member**
2. Enter the email address
3. Select a role:
   - **Admin** - Full access, can manage settings and members
   - **Member** - Can add transactions, view reports, cannot change settings
4. Click **Send Invitation**

The invitation expires in 7 days. Resend if needed.

### Managing Pending Invitations (Admins Only)

Pending invitations appear below the member list:

- View invited email addresses
- See expiration dates
- Cancel invitations if sent in error

### Changing Roles (Admins Only)

1. Find the member in the list
2. Click their current role
3. Select the new role
4. Confirm the change

### Removing Members (Admins Only)

1. Find the member in the list
2. Click **Remove**
3. Confirm the removal

Removed members lose access immediately. Their transactions remain in the workspace.

## FIRE Plan

**Settings → FIRE plan** holds the numbers the FIRE report and simulator use:

- **Birth year** and **Target FIRE age** (45 to 60). Without a birth year the simulator counts years instead of ages.
- **Real return**, the yearly return after inflation (4 to 8 percent)
- **Withdrawal rate** and a **Cautious rate** no higher than it. A 4% rate sets a target of 25 times yearly burn.
- **Emergency fund, months**: months of burn held as cash. Cash above it counts as excess.
- **Default rate** for your secondary currency, used only when no monthly rate is stored

## Exchange Rates

**Settings → Exchange rates** keeps one rate per month between your primary and secondary currency. It shows the latest rate and the 12-month median. Add or replace a month by hand, or import a CSV file and check each row in the preview before saving. Saving a month that already has a rate replaces it.

Reports convert each month at that month's rate. When a month has none, the closest earlier stored month is used, then the closest later one, then the default rate from the FIRE plan.

## Sinking Funds

**Settings → Sinking funds** sets money aside for costs you can see coming, such as school fees or a yearly insurance premium. Each active fund reserves its monthly amount out of liquid cash, up to its target. Spending in a linked category draws the reserve down. Pause a fund to stop it reserving. The FIRE report shows what is left as Safe-to-Spend.

## Notifications

Notification settings control when Allowealth sends alerts.

**Coming soon.** The notification panel displays planned options:

- Budget threshold alerts (80% of limit)
- Large expense monitoring
- Bill due reminders
- Daily financial summaries

## Data

Data settings manage workspace maintenance.

**Coming soon.** Planned options include:

- Clear transaction history
- Export all data
- Factory reset

## Saving Changes

Settings save when you click the **Save Changes** button at the bottom of the page.

Unsaved changes remain if you navigate between tabs. Click **Save Changes** before leaving Settings.

## Best Practices

### Initial Setup

Configure these settings immediately after onboarding:

1. Verify workspace name
2. Confirm currency selection
3. Set week start preference
4. Invite necessary members

### Member Management

- Use **Admin** role sparingly (limit to 1-2 people)
- Review member list quarterly
- Remove inactive members promptly
- Ensure all members enable MFA

### Currency Planning

If you might need multiple currencies:

1. Set both currencies during onboarding
2. Add accounts in both currencies
3. Track exchange rate impacts

You cannot add currencies later without data reset.

## Troubleshooting

### Cannot Change Setting

Some settings disable based on workspace state:

- **Currencies** - Lock after first account/transaction
- **Workspace name** - Members cannot edit
- **Member roles** - Only admins can change

### Invitation Not Received

1. Confirm the email address is correct
2. Check spam/junk folders
3. Wait 5 minutes for delivery
4. Resend the invitation

### Member Cannot Access

1. Verify they accepted the invitation
2. Confirm they use the correct email to log in
3. Check if their invitation expired
4. Send a new invitation if needed

### Settings Not Saving

1. Check internet connection
2. Look for error messages
3. Verify you have permission (admins only for some settings)
4. Refresh and try again

## Related Features

- **Profile** - Update your personal information
- **Security** - Manage MFA, passwords, and API keys
- **Onboarding** - Initial workspace setup
