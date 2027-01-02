import { describe, expect, test } from 'bun:test';
import { googleErrorMessage, googleFailureOf, knownGoogleError } from './google-errors';

const CALLBACK = new Request(
  'https://app.example/api/auth/callback/google?code=secret&state=secret'
);
const redirectTo = (location: string) =>
  new Response(null, { status: 302, headers: { Location: location } });

describe('googleErrorMessage', () => {
  test('has text for a known code and nothing for any other text', () => {
    expect(googleErrorMessage('access_denied')).toContain('cancelled');
    for (const code of ['', null, 'constructor', '<script>alert(1)</script>', 'ACCESS_DENIED']) {
      expect(googleErrorMessage(code)).toBeUndefined();
      expect(knownGoogleError(code)).toBeUndefined();
    }
  });
});

describe('googleFailureOf', () => {
  test('names the operation and a code from the fixed list', () => {
    expect(googleFailureOf(CALLBACK, redirectTo('/login?redirect=%2Fa&error=no_code'))).toEqual({
      operation: 'sign_in.google',
      reasonCode: 'NO_CODE',
    });
    expect(
      googleFailureOf(CALLBACK, redirectTo('/settings/security?error=email_does_not_match'))
    ).toEqual({ operation: 'sign_in.connect_google', reasonCode: 'EMAIL_DOES_NOT_MATCH' });
  });

  test('never repeats a code it does not know', () => {
    expect(googleFailureOf(CALLBACK, redirectTo('/login?error=me@example.com'))).toEqual({
      operation: 'sign_in.google',
      reasonCode: 'UNKNOWN_ERROR',
    });
  });

  test('ignores a sign-in that worked and every other auth request', () => {
    expect(googleFailureOf(CALLBACK, redirectTo('/dashboard'))).toBeUndefined();
    expect(googleFailureOf(CALLBACK, redirectTo('/accounts?error=no_code'))).toBeUndefined();
    expect(googleFailureOf(CALLBACK, new Response('{}'))).toBeUndefined();
    const other = new Request('https://app.example/api/auth/error?error=no_code');
    expect(googleFailureOf(other, redirectTo('/login?error=no_code'))).toBeUndefined();
  });
});
