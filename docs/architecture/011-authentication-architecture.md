# ADR 011: Authentication Architecture

## Status

Accepted

## Context

Allowealth uses Better Auth as its authentication foundation. The system supports multiple authentication methods:

- Email/password with secure hashing (PBKDF2-SHA256)
- OAuth SSO (Google)
- Two-factor authentication (TOTP)
- Passkeys (WebAuthn/FIDO2)

Key requirements:

- Users can link multiple authentication methods to one account
- Implicit account linking is disabled for security
- All auth state lives in Better Auth tables
- The application owns domain data (users, workspaces, financial records)

## Decision

### 1. Better Auth Owns Authentication

All authentication flows run through the shared Better Auth server in `src/lib/auth/server.ts` and the Astro catch-all auth route at `src/pages/api/auth/[...all].ts`.

The application does not maintain:

- Custom OAuth callback handlers
- Pending-link cookies
- Custom OAuth state storage
- Custom session management

### 2. Plugin-Based Architecture

Authentication features are composed via Better Auth plugins:

```typescript
// src/lib/auth/server.ts
import { passkey } from '@better-auth/passkey';
import { twoFactor } from 'better-auth/plugins';

const authPlugins = [
  twoFactor(),
  passkey({
    rpID: getEnv('RP_ID') ?? new URL(getAuthBaseURL()).hostname,
    rpName: getEnv('RP_NAME') ?? 'Allowealth',
    origin: getAuthBaseURL(),
  }),
];
```

| Feature        | Plugin                 | Client Method                     |
| -------------- | ---------------------- | --------------------------------- |
| Email/password | Core                   | `authClient.signIn.email()`       |
| OAuth (Google) | Core                   | `authClient.signIn.social()`      |
| 2FA/MFA        | `twoFactor`            | `authClient.twoFactor.enable()`   |
| Passkeys       | `@better-auth/passkey` | `authClient.passkey.addPasskey()` |

### 3. Explicit Account Linking Only

Implicit linking is disabled:

```typescript
account: {
  accountLinking: {
    disableImplicitLinking: true,
  },
}
```

This produces these behaviors:

| Scenario                          | Behavior                                              |
| --------------------------------- | ----------------------------------------------------- |
| New OAuth user                    | Better Auth creates account; app bootstraps workspace |
| Existing user with linked OAuth   | Sign-in succeeds normally                             |
| Existing local user without OAuth | Sign-in blocked; must link from Security settings     |

### 4. Database Schema

Better Auth owns these tables:

- `user` - Authentication identity
- `session` - Session tokens
- `account` - OAuth account links
- `verification` - Email verification codes
- `twoFactor` - TOTP secrets and backup codes
- `passkey` - WebAuthn credentials

Application domain tables remain separate:

- `users` - Profile data
- `workspaces` - Workspace data
- Financial records (accounts, transactions, budgets)

### 5. Client API

Use the Better Auth client for all authentication operations:

```typescript
import { authClient } from '@/lib/auth/client';

// Sign in with email
await authClient.signIn.email({ email, password });

// Sign in with passkey
await authClient.signIn.passkey();

// Add a passkey (authenticated users only)
await authClient.passkey.addPasskey();

// List user's passkeys
const { data: passkeys } = await authClient.passkey.listUserPasskeys();

// Delete a passkey
await authClient.passkey.deletePasskey({ id });

// Enable 2FA
await authClient.twoFactor.enable();
```

### 6. Security Properties

- **Password hashing**: PBKDF2-SHA256 via Web Crypto API
- **Session security**: HTTP-only cookies with secure flag
- **CSRF protection**: Built into Better Auth
- **Rate limiting**: Per-endpoint rules via `secondaryStorage`
- **2FA**: TOTP with backup codes, asked after every sign-in that creates a session (see below)
- **Passkeys**: WebAuthn; user verification is requested, and for a user with 2FA on, a passkey sign-in without it gets the 2FA step
- **OAuth**: State parameter validation, PKCE where supported

### Two-factor on every sign-in

Better Auth's `twoFactor` plugin only challenges email, username and phone sign-in.
`src/lib/auth/two-factor-sign-in.ts` widens the plugin's own after-hook so a user with 2FA on
gets the same challenge (no session, a short-lived `two_factor` cookie) after:

| Sign-in                                         | Path                             | Second step                                                      |
| ----------------------------------------------- | -------------------------------- | ---------------------------------------------------------------- |
| Email and password                              | `/sign-in/email`                 | TOTP or backup code (library)                                    |
| Google redirect                                 | `/callback/:id`                  | TOTP or backup code, via redirect                                |
| Google ID token                                 | `/sign-in/social` with `idToken` | TOTP or backup code                                              |
| Passkey without user verification               | `/passkey/verify-authentication` | TOTP or backup code                                              |
| Passkey with user verification (PIN, biometric) | `/passkey/verify-authentication` | None: device plus PIN or biometric already counts as two factors |

The Google callback is a browser redirect, so `twoFactorCallbackRedirect()` sends it to
`/login/verify-mfa` instead of returning JSON. It must stay after `twoFactor()` in the plugin list.
Linking Google from settings creates no session and is not challenged.

Passkey user verification comes from the passkey plugin's `authentication.afterVerification`
(`verification.authenticationInfo.userVerified`), which the challenge's matcher reads for the same
request.

**Trusted devices are off.** The verify form never offers them, so `refuseTrustedDevices()` rejects
`trustDevice: true` on the verify endpoints (`TRUST_DEVICE_DISABLED`) and drops any `trust_device`
cookie a browser sends, so no sign-in path can skip the challenge.

**Login activity** is written by `logCompletedSignIn()`, an after-hook behind the challenge: a sign-in
whose session survives the challenge, or a code verification that completes a pending challenge.
Inserting the provisional session logs nothing, and verifying a code during two-factor setup is not
a login.

## Passkeys (WebAuthn)

### Registration Flow

```
User clicks "Add Passkey" in Security settings
  → authClient.passkey.addPasskey()
  → Browser prompts for biometric/PIN
  → Credential created and stored
  → Passkey appears in list
```

### Authentication Flow

```
User clicks "Sign in with Passkey"
  → authClient.signIn.passkey()
  → Browser prompts for biometric/PIN
  → Credential verified
  → Session created, redirect to dashboard
```

### Renaming

`authClient.passkey.updatePasskey({ id, name })` posts to `/passkey/update-passkey`. The app replaces
the plugin's handler for that path in `src/lib/auth/passkey-rename.ts`: names are 1 to 64 characters,
the response holds only the id and name, another user's passkey gets the same 404 as a missing one,
and the old and new names go to the audit log. A passkey without a name is shown as "Passkey".

### Conditional UI

The login page supports browser autofill for passkeys:

```typescript
// Preload conditional UI on login page
if (PublicKeyCredential.isConditionalMediationAvailable?.()) {
  authClient.signIn.passkey({ autoFill: true });
}
```

Add `autocomplete="username webauthn"` to the email field to enable browser passkey suggestions.

### Environment Variables

| Variable     | Purpose                          | Example                           |
| ------------ | -------------------------------- | --------------------------------- |
| `RP_ID`      | Relying Party ID (domain)        | `expenses.allowealth.com`         |
| `RP_NAME`    | Display name for passkey prompts | `Allowealth Expenses`             |
| `PUBLIC_URL` | Origin for WebAuthn              | `https://expenses.allowealth.com` |

### Local Testing with Passkeys

WebAuthn requires a secure context (HTTPS or localhost). For local development:

**Option 1: Use localhost (no HTTPS needed)**

```bash
# .env
PUBLIC_URL=http://localhost:4321
RP_ID=localhost
RP_NAME=Allowealth Local
```

Browsers allow WebAuthn on `localhost` without HTTPS.

**Option 2: Use HTTPS with mkcert**

For testing on mobile devices or when you need a non-localhost domain:

```bash
# Install mkcert
brew install mkcert

# Create local CA and certificates
mkcert -install
mkcert expenses.localhost.test

# Update .env
PUBLIC_URL=https://expenses.localhost.test:4321
RP_ID=expenses.localhost.test
RP_NAME=Allowealth Local
```

Then configure Astro to use HTTPS with the generated certificates.

**Option 3: Use a tunnel (ngrok, cloudflared)**

```bash
# Install cloudflared
brew install cloudflared

# Create tunnel
cloudflared tunnel --url http://localhost:4321

# Update .env with the HTTPS URL
PUBLIC_URL=https://your-tunnel.trycloudflare.com
RP_ID=your-tunnel.trycloudflare.com
```

## Two-Factor Authentication

### Setup Flow

1. User enables 2FA in Security settings
2. QR code displayed for TOTP app scan
3. User enters verification code to confirm
4. Backup codes generated and shown once

### Sign-In Flow

```
Email/password sign-in
  → If 2FA enabled: redirect to /login/verify-mfa
  → User enters TOTP code
  → Session created
```

## OAuth (Google)

### Linking Flow

Users link Google accounts from Security settings while authenticated. The UI calls:

```typescript
await authClient.linkSocial({ provider: 'google' });
```

### Unlinking

Users can unlink Google if they have another sign-in method (password or another OAuth account).

## Consequences

### Positive

- One auth system manages all authentication methods
- No custom OAuth callback code or session management
- Plugin architecture makes adding methods straightforward
- Consistent client API across all auth methods

### Negative

- Users must sign in before linking OAuth accounts (no implicit linking)
- WebAuthn requires HTTPS for non-localhost domains
- Session migration required when switching auth systems

## References

- `src/lib/auth/server.ts` - Better Auth server configuration
- `src/lib/auth/client.ts` - Better Auth client
- `src/db/schema/sqlite/better-auth.ts` - Auth tables
- `src/pages/security.astro` - Security settings UI
- `src/components/molecules/SecurityPasskeysCard.astro` - Passkey management
- `src/components/molecules/LoginForm.astro` - Login with passkey support
- Better Auth Passkey docs: https://better-auth.com/docs/plugins/passkey

## Required MFA for interactive sign-in

Leave `AUTH_MFA_REQUIRED_GENERATION` unset or empty for the default optional enrollment.
A non-empty value of 8–32 lowercase letters, digits or hyphens enables the policy for the
whole deployment. Start the value with a letter or digit and choose a fresh value for each
activation. Use the same configuration on every instance that serves interactive traffic.

Every interactive account, including administrators, needs a confirmed authenticator
enrollment. Complete setup in **Settings → Security** by entering the first authenticator
code. The server checks both the enrollment flag and Better Auth's verified authenticator
record. Starting setup or saving the displayed backup codes alone leaves enrollment incomplete.

| Sign-in method                          | When the policy is required                                                                                 |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Email and password                      | Complete sign-in with an authenticator code or a one-time backup code.                                      |
| Linked Google account                   | Google authenticates the first step. Complete sign-in with an authenticator code or a one-time backup code. |
| Passkey with local user verification    | A PIN or biometric verified by the authenticator completes sign-in for an enrolled account.                 |
| Passkey without local user verification | Complete sign-in with an authenticator code or a one-time backup code.                                      |

Email verification, workspace eligibility, and role checks still apply. The policy covers
interactive sessions and initiating new OAuth consent through the browser. Already issued
OAuth tokens, app passwords, and other non-interactive credentials keep their existing scope
and revocation rules. Trusted-device exemptions remain disabled.

### Activation and onboarding

1. Keep MFA optional while users enroll. Finish installer setup before activation. Users who
   only sign in with Google can use the existing password reset flow for their verified mailbox
   to establish a password before enrolling. Keep the account linking and verification rules
   in place.
2. Confirm that every required user has completed enrollment. Two independently enrolled
   administrators are recommended for lockout prevention. The server enforces enrollment
   per account and does not count administrators. Have each administrator use a separate
   authenticator, store backup codes securely, and test fresh sign-in and backup-code recovery
   in a separate browser profile. Keep deployment configuration access independent of app sign-in.
3. Set a new generation on all instances in a coordinated cutover. Existing browser sessions
   and sign-in challenges require a fresh sign-in. Verify administrator sign-in and check
   that an unenrolled account sees the enrollment message. Keep the previous configuration
   available for rollback.

Required mode serves a closed cohort. Email registration, Google account creation, and
invitation signup pause until the deployment returns to optional mode. Schedule enrollment
for new accounts as a controlled change across the entire deployment. There is no per-user,
per-role or workspace exemption.

### Recovery and rollback

An enrolled user who loses an authenticator can complete the second step with a saved
backup code. Each code works once. A previously registered passkey with local user
verification can also sign in to the enrolled account. Within ten minutes of a qualifying
sign-in, choose **Replace Authenticator** in **Settings → Security**, confirm your password,
and verify a code from the new app. The old authenticator stays active until that code
is accepted. The setup expires after ten minutes. Existing backup codes remain available
for recovery. Regenerate them in Security if you need to replace them. Password reset
preserves MFA enrollment and requires a normal sign-in afterward.
An account that has lost every qualifying sign-in and recovery method remains locked.
Keep an independently enrolled administrator and avoid editing authenticator records by hand.

To roll back the deployment requirement, stop serving interactive traffic during the switch
and unset the generation on all instances. Before reopening traffic, ensure all sessions
and pending sign-in challenges from the prior optional deployment have expired. The
optional configuration reuses its original cookie namespace. With the default lifetimes,
wait seven days after the optional deployment last accepted interactive traffic. The
ten-minute two-factor challenge expires within that window. If your deployment changes
these lifetimes, use the longest configured lifetime across live session and verification
records in SQLite and the configured secondary store. Test the prior optional browser
profile before reopening traffic and confirm it requires sign-in.

Keep the same Better Auth secret and authenticator data so enrolled users keep their
second factors and backup codes. Re-enabling the policy takes a fresh generation and the
same activation checks.

## Installed app lock

App Lock is optional per account and browser profile. The authenticated browser gate
runs before protected rendering and delegates authorization to the existing workspace
and role guards after unlock. Browser session cookies and independently issued API
credentials retain their normal auth requirements.

The App Lock assertion is the sole exception to the Better Auth ceremony rule.
SimpleWebAuthn verifies a fresh assertion for a credential owned by the current
account and requires user verification. The challenge is bound to the authenticated
session and profile. Enrollment and login remain on Better Auth. Unlock does not
create a login session or satisfy an MFA requirement for sign-in.

The passkey insert and its enrollment audit row commit together in SQLite. The
audit actor, workspace, and credential come from persisted account records.

Same-profile recovery revokes existing view grants and requires a new normal
sign-in for the same account. A short-lived recovery cookie admits only the
Better Auth passkey registration endpoints. Financial responses remain behind
App Lock until the new passkey verifies or the account holder explicitly disables
App Lock after fresh sign-in. Pending sign-out applies across the browser profile
and blocks unlock while revocation is pending. A request can only revoke the session
bound to the pending intent.

App Lock supports a single application process. The signed profile preference
survives a restart with a stable Better Auth secret. Pending assertions and view
grants expire on restart. A fresh request remains locked until the user verifies
again. Replicated serving requires shared challenge, grant and revocation state
before App Lock can be supported across workers.

Each view gets its own grant. New documents start locked. An enabled, disabled or
manual-lock event is sent to sibling views through BroadcastChannel and browser
storage. A restored view rechecks the latest event. Browser lifecycle signals can
hide content once delivered. They cannot control the timing of OS app switcher
snapshots. Hardware authenticator, physical PWA and screen reader checks are separate
from automated Chromium coverage.

## Offline copy

A person can keep an encrypted copy of Home, and of three months of Activity, Accounts and Budget,
on one device and read it without internet. The copy holds the pages as the server renders them, so
there is no second set of views. It is the only
exception to the rule that financial responses stay behind the session and App Lock. Opening it
needs neither, only the password chosen for the copy.

- Saving requests the pages themselves, so the same session, workspace and App Lock checks apply.
  The `X-Offline-Copy` header names the currency and months. It changes only what is rendered:
  periods outside the copy, relative words such as "Today", and App Lock's view grant are left out.
  Every page must carry the owner tag of the person who is saving.
- The browser derives a non-extractable AES-GCM key with PBKDF2-SHA-256 at the
  [iteration count OWASP recommends](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#pbkdf2),
  with a new salt and IV on every save. The password never leaves the browser.
- IndexedDB holds the ciphertext, format version, salt, IV, save time and expiry. The two dates are
  also inside the ciphertext, and a mismatch is refused. Next to them is an owner tag: an HMAC of
  the user and workspace under the server secret, opaque on the device. Without it, the browser
  could not tell that somebody else has signed in.
- Every page rendered by the server records its owner tag and compares it with the copy's. The copy
  is deleted when nobody is signed in, when the user or workspace differs, and after seven days. A
  page that could not check the session leaves the tag out, so a server fault deletes nothing.
  Each deletion or change of owner raises a revision number, so a save already under way cannot
  store its result.
- `public/app-lock-worker.js` keeps the unlock page and every build file from the first save on,
  from a list that `scripts/offline-reader-files.ts` writes at build time. Without a saved copy it
  keeps nothing. It never stores an API response or a
  signed-in page. Its App Lock grants work as described above. A copy names its build, and the
  worker keeps that build's files until the copy is replaced or deleted, so an update does not
  break it.
- `src/lib/offline-copy/show-pages.client.ts` gives the opened pages to Astro's router. The content
  policy of the unlock page stays in force.
- Nothing can be written from an open copy. A list names the controls that only read, and every
  other control is refused, also by keyboard. The page blocks the browser's ways to send a request
  or open a window. Its policy allows connections to `/api/ready` only, and an opened window cannot
  be reached from it. The worker records
  the page before it opens and refuses everything but its static files and `/api/ready`, also after
  the worker restarts or the connection returns.
- The live app comes first in the worker. When storage does not say which copies are open, the worker
  lets requests pass, and the locks in the page and its policy still hold for the copy.
- The page keeps the opened copy in memory. It drops it when the page is hidden, closed, restored
  from the page cache, or idle for as long as App Lock allows.

Deletion runs only when Allowealth is opened on the device. Revoking a lost phone's session removes
its copy the next time the app opens there with a connection. Until then the password is the
protection, and an attacker who extracts the ciphertext can guess passwords offline without the
seven-day limit.
