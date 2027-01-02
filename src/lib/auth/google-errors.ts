import {
  MFA_ENROLLMENT_MESSAGE,
  MFA_ENROLLMENT_REQUIRED,
  MFA_SIGNUP_MESSAGE,
  MFA_SIGNUP_PAUSED,
} from './mfa-policy';

const START_AGAIN =
  'That Google page expired or was opened in another browser. Start again from this page.';
const NOT_CONFIRMED = 'Google did not confirm the request. Wait a minute, then try again.';
const NO_ACCOUNT = 'Your account could not be opened. Try again, or contact your administrator.';
const NEEDS_INVITATION =
  'New accounts need an invitation. Ask your workspace admin for an invitation link.';

const MESSAGES = {
  access_denied: 'Google was cancelled, so nothing changed. Try again when you are ready.',
  state_mismatch: START_AGAIN,
  state_not_found: START_AGAIN,
  state_invalid: START_AGAIN,
  invalid_callback_request: START_AGAIN,
  no_code: START_AGAIN,
  invalid_code: NOT_CONFIRMED,
  issuer_mismatch: NOT_CONFIRMED,
  issuer_missing: NOT_CONFIRMED,
  nonce_binding_missing: NOT_CONFIRMED,
  unable_to_get_user_info: NOT_CONFIRMED,
  server_error: NOT_CONFIRMED,
  temporarily_unavailable: NOT_CONFIRMED,
  email_not_found: 'Google did not share an email address. Choose a Google account that has one.',
  email_not_verified:
    'Google has not verified the email address of that account. Verify it with Google, then try again.',
  account_not_linked:
    'This Google account is not connected yet. Sign in another way, then connect Google in Settings > Sign-in & security.',
  email_does_not_match:
    'That Google account has a different email address. Choose the one with the same email as your Allowealth account.',
  account_already_linked_to_different_user:
    'That Google account is already connected to another Allowealth account. Choose a different one.',
  unable_to_link_account:
    'That Google account could not be connected. Sign in again, then try once more.',
  signup_disabled: NEEDS_INVITATION,
  INVITATION_REQUIRED: NEEDS_INVITATION,
  INVALID_INVITATION: NEEDS_INVITATION,
  [MFA_ENROLLMENT_REQUIRED]: MFA_ENROLLMENT_MESSAGE,
  [MFA_SIGNUP_PAUSED]: MFA_SIGNUP_MESSAGE,
  unable_to_create_user: NO_ACCOUNT,
  unable_to_create_session: NO_ACCOUNT,
  unable_to_update_account: NO_ACCOUNT,
  internal_server_error: NO_ACCOUNT,
} as const;

export type GoogleErrorCode = keyof typeof MESSAGES;

export function knownGoogleError(code: string | null | undefined): GoogleErrorCode | undefined {
  return code && Object.hasOwn(MESSAGES, code) ? (code as GoogleErrorCode) : undefined;
}

export function googleErrorMessage(code: string | null | undefined): string | undefined {
  const known = knownGoogleError(code);
  return known && MESSAGES[known];
}

const CALLBACK_PATH = '/api/auth/callback/google';
const FAILURE_OPERATIONS: Record<string, string> = {
  '/login': 'sign_in.google',
  '/signup': 'sign_in.google',
  '/settings/security': 'sign_in.connect_google',
};

export function googleFailureOf(
  request: Request,
  response: Response
): { operation: string; reasonCode: string } | undefined {
  const url = new URL(request.url);
  if (url.pathname !== CALLBACK_PATH) return undefined;
  const location = response.headers.get('location');
  if (!location || !URL.canParse(location, url)) return undefined;
  const target = new URL(location, url);
  const error = target.searchParams.get('error');
  if (!error || !Object.hasOwn(FAILURE_OPERATIONS, target.pathname)) return undefined;
  return {
    operation: FAILURE_OPERATIONS[target.pathname],
    reasonCode: knownGoogleError(error)?.toUpperCase() ?? 'UNKNOWN_ERROR',
  };
}
