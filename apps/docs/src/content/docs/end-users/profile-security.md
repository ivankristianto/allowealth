---
title: Profile and Security
description: Manage your personal information, secure your account with two-step verification, and control AI assistant access with connected apps and app passwords.
draft: false
head: []
sidebar:
  label: Sign-in and security
  order: 12
audience:
  - user
---

Manage your personal information and secure your account. Open **Settings** from the sidebar (or **More → Settings** on a phone). Profile, sign-in, apps and activity sit in the **You** group.

## Profile

Update your personal information and manage your email address.

### Update Your Name

1. Open **Settings → Profile**
2. Edit the **Full Name** field
3. Click **Save Changes**

Your name appears in transaction records and member lists.

### Change Your Email

1. Open **Settings → Profile**
2. Edit the **Email** field
3. Click **Save Changes**
4. Check your new email for a verification link
5. Click the link to confirm the change

**Important:** The change remains pending until you verify the new email. You can continue using Allowealth during this period.

### Cancel Email Change

If you change your mind before verifying:

1. Look for the pending change banner on **Settings → Profile**
2. Click **Cancel Change**
3. Your email reverts to the previous address

### Resend Verification Email

If the verification email does not arrive:

1. Wait 60 seconds (rate limit applies)
2. Click **Resend Email**
3. Check spam/junk folders
4. Verify the email address has no typos

## Security

Protect your account with multiple security layers.

### Two-step verification

Two-step verification asks for a code from your authenticator app when you sign in. Even if someone obtains your password, they cannot access your account without the second factor.

#### Turn on two-step verification

1. Open **Settings → Sign-in & security**
2. Next to **Two-step verification**, click **Turn on**
3. Enter your password and click **Continue**
4. Scan the QR code with your authenticator app, or type in the setup key
5. Enter the 6-digit code from the app
6. Click **Verify and turn on**

#### Save Backup Codes

After you turn it on, you receive backup codes:

1. Click **Download** or **Copy** to save them
2. Store in a secure location (password manager or physical safe)
3. Each code works once if you lose access to your authenticator app

**Warning:** Without backup codes, losing your authenticator app can lock you out until you turn two-step verification off and on again from a device that is still signed in.

#### Turn off two-step verification

1. Open **Settings → Sign-in & security**
2. Under **Two-step verification**, click **Turn off**
3. Enter your password and click **Turn off**

A password alone then opens your account. If your administrator requires two-step verification, **Replace authenticator** appears instead of **Turn off**.

#### Make new backup codes

1. Open **Settings → Sign-in & security**
2. Under **Two-step verification**, click **New backup codes**
3. Enter your password and click **Make new codes**
4. Save the new codes
5. Old codes become invalid

Make new codes if you:

- Used most of your backup codes
- Suspect someone obtained your codes
- Lost your stored codes

### Google

The **Google** row says whether your Google account is connected, and with which email.

To connect Google:

1. Sign in with your current account method
2. Open **Settings → Sign-in & security**
3. Next to **Google**, click **Connect**
4. Complete the Google confirmation flow

To disconnect Google:

1. Open **Settings → Sign-in & security**
2. Next to **Google**, click **Disconnect**

If Google is your only way to sign in, you cannot disconnect it.

### Passkeys

Passkeys let you sign in with your face, fingerprint, device PIN or a hardware security key instead of a password.

To add a passkey, open **Settings → Sign-in & security**, click **Add** next to **Passkeys** and follow your device's prompt. A new passkey is listed as "Passkey" until you name it.

To rename a passkey, click the pencil next to it, type a name of up to 64 characters and click **Save**. The name is only a label, so the passkey keeps working for sign-in and app lock.

To remove a passkey, click the trash icon next to it and confirm. You can no longer sign in with it.

### Your devices

**Your devices** lists every device signed in to your account, with its IP address and when it signed in. Long IPv6 addresses are shortened.

- To sign out one device, click **Sign out** next to it and confirm
- To keep only the device you are using, click **Sign out all other devices** and confirm

**App lock** appears here in the installed app. See [Lock it with App Lock](/end-users/on-your-phone/#lock-it-with-app-lock).

### Connected Apps

Connected Apps lists the AI assistants you gave a 24-hour token, and the permissions of each. [Connect an AI agent](/end-users/connect-an-ai-agent/) explains how to connect one, what it can do and how to take access away.

### App Passwords

App passwords are long-lived tokens for scripts, scheduled jobs and AI agents that cannot open a browser to sign in. They work with the MCP endpoint (`/api/mcp`), the local MCP server, and a fixed list of REST API routes. See [Connect an AI agent over REST](/reference/ai-agent-rest/) for that list.

#### Create an App Password

Creating one needs a sign-in from the last 15 minutes. If your sign-in is older, the dialog offers **Sign in again**. Signing out also disconnects your connected apps.

1. Open **Settings → Apps & API access**
2. In **App Passwords**, click **Create**
3. Enter a name you will recognize later (for example, "Nightly import script")
4. Choose the access:
   - **Read only** lists accounts, categories, transactions, budgets and the dashboard. Over REST it also reads scheduled items and reports
   - **Read and write** can also add expenses and income. Over REST it can also edit transactions, add scheduled items and mark bills paid
   - **Custom** shows every permission, grouped by what it touches (transactions, budgets, recurring bills and so on). Tick only what the job needs. Unlike the presets, a custom token never gains permissions added in later releases
5. Optionally, set **Limits** on what it may change:
   - **Only these categories**: tick the categories it may use. Adding, editing or deleting a transaction, adding or editing a recurring bill, and marking a bill paid must use one of them, and it cannot move a transaction or a bill out of a category you did not tick. Transfers have no category, so it cannot add, edit, delete or switch to one
   - **Only its own transactions**: it can edit or delete only transactions it added itself
   - Limits never hide anything: the token still reads every account, category, budget and report its access allows
6. Choose when it expires: 30 days, 90 days, 1 year, or no expiry
7. Click **Create**
8. **Copy the token now.** It starts with `aw_pat_` and is shown only once

Use it as a Bearer token:

```bash
curl -X POST https://your-allowealth-domain.com/api/mcp \
  -H "Authorization: Bearer aw_pat_..." \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

For the local MCP server, set it as `ALLOWEALTH_ACCESS_TOKEN`. The same header works on the [REST routes app passwords can use](/reference/ai-agent-rest/).

#### Store App Passwords Securely

- Keep them in a password manager or your CI secret store
- Never commit them to version control
- Never paste them into email or chat
- Prefer **Read only**, or **Custom** with just what the job needs, and an expiry date. For a token that writes, add **Limits**

#### Edit an App Password

1. Find it in the **App Passwords** list
2. Click **Edit**, change the name, the access or the limits, and click **Save**

The token itself does not change, so nothing needs a new secret. The new access applies from its next request. Like creating one, editing needs a sign-in from the last 15 minutes.

#### Revoke an App Password

1. Find it in the **App Passwords** list
2. Click **Revoke** and confirm

Anything using it loses access on its next request. App passwords are **not** revoked when you sign out or change your password, so revoke them yourself when you stop using them. They also stop working when they expire, when your account is deleted, or when you leave the workspace.

#### What the List Shows

- **Name** you gave it
- **Access**: **Read only**, **Read and write**, or the custom permissions as small labels
- **Limits**, when set: "2 categories", "Own transactions only"
- **Hint**: the first characters of the token, so you can tell tokens apart
- **Created**, **Last used** and **Expires** dates

Creating, editing and revoking app passwords appears in **Settings → Security activity**. Click **Activity** on a token to see only what that token did, including requests it was refused.

### Security Events

**Settings → Security activity** starts with an overview:

- A card for requests blocked in the last 7 days. It shows only when there were some
- **Who made changes**, a chart of the last 30 days that separates your changes from those of connected apps. Tap a day to see its numbers. A very busy day has its bar cut short, with the real number below the chart

The list below it groups events by day and folds repeats into one line, such as "Agent added 4 transactions". Open a line to see each item. Filter the list with:

- **Access**: sign-ins, sessions, passwords, passkeys, two-step verification, connected apps, members and profile
- **Money**: transactions, accounts, budgets, categories and recurring items
- **Blocked**: requests a token was refused, including routes and MCP tools it can never use and writes its limits refuse. Each token shows the same refusal at most once, and at most five refusals in all, every 10 minutes

Changes made with an app password or connected app start with the token's name. A revoked token keeps its name here. **Download all raw data (CSV)** contains every record.

Review this log periodically for unauthorized activity.

## Best Practices

### Secure Your Account

1. **Turn on two-step verification** - The single most effective security measure
2. **Use a strong password** - Unique to Allowealth, 12+ characters
3. **Save backup codes** - Store outside Allowealth
4. **Review security events** - Check monthly for suspicious activity
5. **Revoke unused app passwords** - Minimize attack surface

### Email Security

- Use a secure email provider
- Turn on two-step verification for your email account
- Keep your Allowealth email current
- Watch for phishing attempts pretending to be Allowealth

### Device Security

- Log out on shared computers
- Do not save passwords on public devices
- Use device lock screens
- Keep operating systems and browsers updated

## Troubleshooting

### Cannot turn on two-step verification

1. Ensure you have an authenticator app installed
2. Check your device's camera works for QR scanning
3. Verify your system time is accurate (time drift breaks TOTP codes)
4. Try manual code entry instead of QR scan

### Lost Authenticator App

1. Use a backup code to log in
2. Open **Settings → Sign-in & security**
3. Turn off two-step verification
4. Turn it on again with your new device
5. Save the new backup codes

If you have no backup codes and no verified session, you may need help from your workspace administrator.

### App Password Not Working

1. Verify the token is copied completely, including the `aw_pat_` prefix, with no extra spaces
2. Check whether it expired in the **App Passwords** list
3. Confirm it was not revoked
4. A read-only token cannot add expenses or income; create a read-and-write one if the job needs it
5. Create a new app password if necessary

### Email Verification Not Arriving

1. Check spam/junk folders
2. Verify the email address has no typos
3. Wait 5 minutes for delivery
4. Click **Resend** after the cooldown period
5. Try a different email address if problems persist

## Related Features

- **Settings** - Your profile, sign-in, apps and activity, plus workspace preferences, members and data
- **API Overview** - Technical reference for the MCP endpoint
